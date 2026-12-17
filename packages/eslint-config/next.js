// Configuration ESLint de l'application Next.js : base commune + règles Next.
import nextVitals from 'eslint-config-next/core-web-vitals';
import base from './base.js';

export default [
  ...nextVitals,
  ...base,
  {
    rules: {
      'react/no-danger': 'error',
      'no-console': ['error', { allow: ['warn', 'error'] }],
    },
  },
];
