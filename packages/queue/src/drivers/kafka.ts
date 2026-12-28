import { Kafka, logLevel, type Consumer } from 'kafkajs';
import type { KafkaQueueConfig, Queue } from '../types.js';

/** Apache Kafka, self hosted or managed. */
export async function createDriver({ brokers, topic, groupId, ssl, ca, sasl }: KafkaQueueConfig): Promise<Queue> {
  const kafka = new Kafka({
    clientId: 'qelos',
    brokers,
    ssl: ca ? { ca: [ca.replace(/\\n/g, '\n')] } : ssl,
    sasl: sasl as any,
    logLevel: logLevel.WARN,
  });

  // managed clusters often forbid creating topics on the fly. An existing topic is left as it is.
  const admin = kafka.admin();
  try {
    await admin.connect();
    await admin.createTopics({ waitForLeaders: true, topics: [{ topic, numPartitions: 10 }] });
  } catch (err: any) {
    console.warn(`could not create the kafka topic "${topic}", it has to exist already:`, err.message);
  } finally {
    await admin.disconnect();
  }

  const producer = kafka.producer();
  await producer.connect();
  let consumer: Consumer | undefined;

  return {
    async publish(message) {
      await producer.send({ topic, messages: [{ value: message }] });
    },

    async consume(handler, { batchSize }) {
      consumer = kafka.consumer({ groupId });
      await consumer.connect();
      await consumer.subscribe({ topic, fromBeginning: true });
      await consumer.run({
        eachBatchAutoResolve: false,
        eachBatch: async ({ batch, resolveOffset, heartbeat, isRunning, isStale }) => {
          for (let i = 0; i < batch.messages.length && isRunning() && !isStale(); i += batchSize) {
            const messages = batch.messages.slice(i, i + batchSize);
            // a slow batch must not get the consumer expelled from its group
            const beat = setInterval(() => heartbeat().catch(() => {}), 3000);
            try {
              await handler(messages.map((message) => message.value!.toString()));
            } finally {
              clearInterval(beat);
            }
            resolveOffset(messages[messages.length - 1].offset);
            await heartbeat();
          }
        },
      });
    },

    async close() {
      await consumer?.disconnect();
      await producer.disconnect();
    },
  };
}
