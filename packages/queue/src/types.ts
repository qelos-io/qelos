/**
 * Handles a batch. Resolving acknowledges all of it; rejecting leaves it for redelivery.
 * Delivery is at least once, so a handler has to tolerate seeing a message again.
 */
export type BatchHandler = (messages: string[]) => Promise<void>;

export interface Queue {
  publish(message: string): Promise<void>;
  /** one batch is handled at a time: what arrives meanwhile makes the next one */
  consume(handler: BatchHandler, options: { batchSize: number }): Promise<void>;
  /** stops consuming, waits for the batch being handled, and disconnects */
  close(): Promise<void>;
}

export interface RedisQueueConfig {
  provider: 'redis';
  url: string;
  /** stream name */
  name: string;
  /** milliseconds after which an unacknowledged message is taken over */
  visibilityTimeout: number;
}

export interface SqsQueueConfig {
  provider: 'sqs';
  queueUrl: string;
  region?: string;
  /** for SQS compatible servers */
  endpoint?: string;
  visibilityTimeout: number;
}

export interface KafkaQueueConfig {
  provider: 'kafka';
  brokers: string[];
  topic: string;
  groupId: string;
  ssl: boolean;
  /** PEM certificate of the cluster's authority, as managed clusters provide */
  ca?: string;
  sasl?: { mechanism: string; username: string; password: string };
}

export type QueueConfig = RedisQueueConfig | SqsQueueConfig | KafkaQueueConfig;
