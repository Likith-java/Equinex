import { motion, useReducedMotion } from "framer-motion";

export default function AnimatedStockCard({
  children,
  className,
  delay = 0,
  ...props
}) {
  const reduceMotion = useReducedMotion();

  return (
    <motion.div
      {...props}
      className={className}
      layout
      initial={{ opacity: 0, y: reduceMotion ? 0 : 10 }}
      animate={{ opacity: 1, y: 0 }}
      whileHover={reduceMotion ? undefined : { y: -3 }}
      transition={{ duration: reduceMotion ? 0 : 0.22, delay }}
    >
      {children}
    </motion.div>
  );
}
