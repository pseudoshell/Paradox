import { AlertCircle, CheckCircle2 } from 'lucide-react';

const ERROR_MESSAGES: Record<string, string> = {
  invalid_credentials: 'The email or password is incorrect.',
  invalid_input: 'Check the information you entered and try again.',
  session_expired: 'That recovery session has expired. Request a new link.',
  temporarily_unavailable: 'Authentication is temporarily unavailable. Please try again.',
  workspace_unavailable: 'Your account workspace could not be opened. Please try again.',
};

const STATUS_MESSAGES: Record<string, string> = {
  password_updated: 'Password updated. Sign in again to continue.',
};

export function AuthNotice({
  error,
  status,
}: {
  error?: string;
  status?: string;
}) {
  const message = error
    ? ERROR_MESSAGES[error]
    : status
      ? STATUS_MESSAGES[status]
      : undefined;

  if (!message) {
    return null;
  }

  const isError = Boolean(error);

  return (
    <div
      role={isError ? 'alert' : 'status'}
      className={
        isError
          ? 'mb-4 flex items-start gap-2.5 rounded-[10px] border border-red-500/20 bg-red-500/[0.06] px-3.5 py-2.5 text-[12.5px] leading-5 text-red-300'
          : 'mb-4 flex items-start gap-2.5 rounded-[10px] border border-emerald-500/20 bg-emerald-500/[0.06] px-3.5 py-2.5 text-[12.5px] leading-5 text-emerald-300'
      }
    >
      {isError ? (
        <AlertCircle className="mt-0.5 h-3.5 w-3.5 shrink-0" strokeWidth={2} />
      ) : (
        <CheckCircle2 className="mt-0.5 h-3.5 w-3.5 shrink-0" strokeWidth={2} />
      )}
      <span>{message}</span>
    </div>
  );
}
