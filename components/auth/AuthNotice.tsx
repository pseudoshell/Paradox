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

  return (
    <div
      role={error ? 'alert' : 'status'}
      className={
        error
          ? 'mb-4 rounded-[8px] border border-red-500/20 bg-red-500/[0.07] px-3 py-2.5 text-[12px] leading-5 text-red-700 dark:text-red-300'
          : 'mb-4 rounded-[8px] border border-emerald-500/20 bg-emerald-500/[0.07] px-3 py-2.5 text-[12px] leading-5 text-emerald-700 dark:text-emerald-300'
      }
    >
      {message}
    </div>
  );
}
