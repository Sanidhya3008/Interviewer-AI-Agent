import React from 'react';

const Icon: React.FC<{ path: string; className?: string }> = ({ path, className }) => (
  <svg className={`w-6 h-6 ${className}`} fill="currentColor" viewBox="0 0 24 24">
    <path d={path} />
  </svg>
);

export default Icon;