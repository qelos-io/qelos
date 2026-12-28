import { randomUUID } from 'node:crypto';
import { setTimeout as sleep } from 'node:timers/promises';
import { DeleteMessageBatchCommand, ReceiveMessageCommand, SendMessageCommand, SQSClient } from '@aws-sdk/client-sqs';
import type { Queue, SqsQueueConfig } from '../types.js';

/** the most SQS hands out or deletes in one call */
const SQS_BATCH = 10;

/** Amazon SQS, standard and FIFO queues. Credentials come from the usual AWS environment variables. */
export async function createDriver({ queueUrl, region, endpoint, visibilityTimeout }: SqsQueueConfig): Promise<Queue> {
  const client = new SQSClient({ region, endpoint });
  const fifo = queueUrl.endsWith('.fifo');
  const abort = new AbortController();
  let loop: Promise<void> | undefined;

  async function receive(max: number, waitSeconds: number) {
    const { Messages = [] } = await client.send(new ReceiveMessageCommand({
      QueueUrl: queueUrl,
      MaxNumberOfMessages: Math.min(max, SQS_BATCH),
      WaitTimeSeconds: waitSeconds,
      VisibilityTimeout: Math.ceil(visibilityTimeout / 1000),
    }), { abortSignal: abort.signal });
    return Messages;
  }

  return {
    async publish(message) {
      await client.send(new SendMessageCommand({
        QueueUrl: queueUrl,
        MessageBody: message,
        ...(fifo ? { MessageGroupId: randomUUID(), MessageDeduplicationId: randomUUID() } : {}),
      }));
    },

    async consume(handler, { batchSize }) {
      loop = (async () => {
        while (!abort.signal.aborted) {
          try {
            // long polling keeps an idle consumer cheap
            const messages = await receive(batchSize, 20);
            // take what else is already waiting, up to the batch size
            let last = messages.length;
            while (last === SQS_BATCH && messages.length < batchSize) {
              const more = await receive(batchSize - messages.length, 0);
              messages.push(...more);
              last = more.length;
            }
            if (!messages.length) continue;

            await handler(messages.map((message) => message.Body!));
            for (let i = 0; i < messages.length; i += SQS_BATCH) {
              await client.send(new DeleteMessageBatchCommand({
                QueueUrl: queueUrl,
                Entries: messages.slice(i, i + SQS_BATCH).map(({ ReceiptHandle }, index) => ({ Id: String(index), ReceiptHandle })),
              }));
            }
          } catch (err: any) {
            if (abort.signal.aborted) break;
            console.warn('queue batch failed, it will be delivered again:', err.message);
            await sleep(1000);
          }
        }
      })();
    },

    async close() {
      abort.abort();
      await loop;
      client.destroy();
    },
  };
}
