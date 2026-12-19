import type { ButtonHTMLAttributes } from 'react';

/** 语义按钮：结构与状态由本层负责，视觉由外部主题层注入。 */
export const SemanticButton: React.FC<ButtonHTMLAttributes<HTMLButtonElement> & {
  variant?: 'filled' | 'default';
}> = ({ variant = 'default', className = '', ...rest }) => (
  <button className={`semantic-button ${className}`} data-variant={variant} {...rest} />
);
