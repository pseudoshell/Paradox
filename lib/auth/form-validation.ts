import { z } from 'zod';

const email = z
  .string()
  .trim()
  .min(1)
  .max(254)
  .email()
  .transform((value) => value.toLowerCase());

const password = z.string().min(8).max(128);

export const signInSchema = z.object({
  email,
  password: z.string().min(1).max(128),
});

export const signUpSchema = z
  .object({
    email,
    password,
    passwordConfirmation: z.string(),
  })
  .refine((value) => value.password === value.passwordConfirmation, {
    path: ['passwordConfirmation'],
  });

export const recoveryRequestSchema = z.object({ email });

export const passwordUpdateSchema = z
  .object({
    password,
    passwordConfirmation: z.string(),
  })
  .refine((value) => value.password === value.passwordConfirmation, {
    path: ['passwordConfirmation'],
  });

export function readStringField(formData: FormData, name: string): string {
  const value = formData.get(name);
  return typeof value === 'string' ? value : '';
}
