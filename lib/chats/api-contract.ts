import { z } from 'zod';

const productIdSchema = z.string().uuid();
const timestampSchema = z.string().min(1).transform((val) => {
  const parsed = new Date(val);
  return Number.isNaN(parsed.getTime()) ? val : parsed.toISOString();
});
const descriptorSchema = z.record(z.string(), z.unknown());


const numericPositionSchema = z.union([
  z.number().int().safe(),
  z.string().transform((val) => {
    const num = Number(val);
    if (!Number.isSafeInteger(num)) throw new Error('Invalid integer position');
    return num;
  }),
]);

export const cloudChatSummarySchema = z.object({
  archivedAt: timestampSchema.nullable().optional().default(null),
  branchAtPosition: numericPositionSchema.nullable().optional().default(null),
  createdAt: timestampSchema,
  id: productIdSchema,
  mode: z.enum(['chat', 'search', 'research']),
  modelId: z.string().min(1).max(200),
  parentChatId: productIdSchema.nullable().optional().default(null),
  title: z.string().min(1).max(200),
  updatedAt: timestampSchema,
}).strict();


export const cloudMessageSchema = z.object({
  attachmentDescriptors: z.array(descriptorSchema),
  chatId: productIdSchema,
  completedAt: timestampSchema.nullable(),
  content: z.string(),
  createdAt: timestampSchema,
  errorCode: z.string().nullable(),
  errorMessage: z.string().nullable(),
  id: productIdSchema,
  modelId: z.string().max(200).nullable().optional(),
  position: z.number().int().nonnegative(),
  role: z.enum(['assistant', 'system', 'tool', 'user']),
  sourceDescriptors: z.array(descriptorSchema),
  status: z.enum([
    'accepted',
    'cancelled',
    'completed',
    'failed',
    'streaming',
  ]),
  updatedAt: timestampSchema,
}).strict();

export const cloudChatPageSchema = z.object({
  chats: z.array(cloudChatSummarySchema),
  nextCursor: z.string().min(1).max(512).nullable(),
}).strict();

export const cloudChatMutationSchema = z.object({
  chat: cloudChatSummarySchema,
}).strict();

export const cloudChatDeletionSchema = z.object({
  deletedChatId: productIdSchema,
}).strict();

export const cloudMessagePageSchema = z.object({
  messages: z.array(cloudMessageSchema),
  nextPosition: z.number().int().nonnegative().nullable(),
  previousPosition: z.number().int().nonnegative().nullable(),
}).strict();

export const cloudChatTurnReservationSchema = z.object({
  createdAt: timestampSchema,
  initialEventId: productIdSchema,
  initialEventSequence: z.number().int().positive(),
  outputMessageId: productIdSchema,
  outputMessagePosition: z.number().int().nonnegative(),
  replayed: z.boolean(),
  requestMessageId: productIdSchema,
  requestMessagePosition: z.number().int().nonnegative(),
  runId: productIdSchema,
  runStatus: z.enum([
    'cancelled',
    'expired',
    'failed',
    'queued',
    'running',
    'succeeded',
    'waiting',
  ]),
}).strict();

export const cloudChatApiErrorSchema = z.object({
  code: z.string(),
  message: z.string(),
  request_id: z.string().uuid(),
  retryable: z.boolean(),
}).strict();

export type CloudChatSummary = z.infer<typeof cloudChatSummarySchema>;
export type CloudMessage = z.infer<typeof cloudMessageSchema>;
export type CloudChatPage = z.infer<typeof cloudChatPageSchema>;
export type CloudChatMutation = z.infer<typeof cloudChatMutationSchema>;
export type CloudChatDeletion = z.infer<typeof cloudChatDeletionSchema>;
export type CloudMessagePage = z.infer<typeof cloudMessagePageSchema>;
export type CloudChatTurnReservation = z.infer<
  typeof cloudChatTurnReservationSchema
>;
