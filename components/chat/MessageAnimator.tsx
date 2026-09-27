import { motion, useReducedMotion } from 'framer-motion';
import { ReactNode, memo } from 'react';

interface MessageAnimatorProps {
  children: ReactNode;
  isNew: boolean;
}

function MessageAnimatorComponent({ children, isNew }: MessageAnimatorProps) {
  const shouldReduceMotion = useReducedMotion();

  if (!isNew) {
    return <div className="w-full">{children}</div>;
  }

  return (
    <motion.div
      initial={{ opacity: 0, y: shouldReduceMotion ? 0 : -8 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{
        duration: 0.24,
        ease: [0.16, 1, 0.3, 1],
      }}
      className="w-full"
    >
      {children}
    </motion.div>
  );
}

export const MessageAnimator = memo(MessageAnimatorComponent);
