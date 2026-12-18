module.exports = {
  root: true,
  extends: ['eslint:recommended', 'plugin:n/recommended', 'prettier'],
  plugins: ['n'],
  env: {
    node: true,
    es2022: true,
  },
  parserOptions: {
    ecmaVersion: 2022,
  },
  rules: {
    'n/no-missing-require': 'off',
    'n/no-unpublished-require': 'off',
    'n/no-process-exit': 'off',
    'no-unused-vars': ['error', { argsIgnorePattern: '^_', varsIgnorePattern: '^_' }],
  },
  overrides: [
    {
      files: ['web-frontend/**/*.js', 'web-frontend/**/*.jsx'],
      env: {
        browser: true,
        es2022: true,
        node: false,
      },
      parserOptions: {
        ecmaVersion: 'latest',
        sourceType: 'module',
        ecmaFeatures: {
          jsx: true,
        },
      },
      plugins: ['react'],
      rules: {
        'n/no-unsupported-features/es-syntax': 'off',
        'n/no-missing-import': 'off',
        'n/no-unpublished-import': 'off',
        // Mark identifiers used in JSX as used so core no-unused-vars works.
        'react/jsx-uses-react': 'error',
        'react/jsx-uses-vars': 'error',
        'react/react-in-jsx-scope': 'off',
      },
    },
    {
      files: ['**/*.test.js', '**/*.test.jsx', '**/__tests__/**/*.js', '**/__tests__/**/*.jsx'],
      env: {
        jest: true,
      },
      rules: {
        'n/no-unpublished-require': 'off',
        'n/no-missing-require': 'off',
      },
    },
    {
      files: ['**/*.test.ts', '**/__tests__/**/*.ts'],
      env: {
        jest: true,
      },
    },
  ],
};
