/** @type {import('tailwindcss').Config} */
export default {
  content: ['./index.html', './src/**/*.{js,jsx}'],
  theme: {
    fontSize: {
      xs: ['13px', { lineHeight: '18px' }],
      sm: ['14px', { lineHeight: '20px' }],
      base: ['16px', { lineHeight: '24px' }],
      xl: ['20px', { lineHeight: '28px' }],
      '2xl': ['28px', { lineHeight: '34px' }],
    },
    borderRadius: {
      none: '0px',
      control: '6px',
      card: '10px',
      modal: '16px',
      full: '9999px',
    },
    extend: {
      colors: {
        brand: {
          DEFAULT: '#0B5D66',
          hover: '#084850',
          light: '#E6F0EF',
        },
        canvas: '#EEF2F1',
        surface: {
          DEFAULT: '#FFFFFF',
        },
        ink: {
          DEFAULT: '#17252B',
          primary: '#17252B',
          secondary: '#526168',
          muted: '#526168',
        },
        line: '#CBD5D2',
        attention: '#E8A317',
        status: {
          Submitted: {
            bg: '#E8F1F8',
            text: '#1D4F6C',
            dot: '#3978A8',
          },
          Assigned: {
            bg: '#EFEAF7',
            text: '#553B8A',
            dot: '#7B61AD',
          },
          InProgress: {
            bg: '#FBF1D6',
            text: '#6B4A00',
            dot: '#C8940A',
          },
          Resolved: {
            bg: '#E6F4EC',
            text: '#1D5C3A',
            dot: '#2E8B57',
          },
          Rejected: {
            bg: '#FBE9EA',
            text: '#8A1C24',
            dot: '#C0392B',
          },
        },
      },
      fontFamily: {
        sans: ['"Public Sans"', 'system-ui', '-apple-system', 'Segoe UI', 'sans-serif'],
      },
      boxShadow: {
        panel: '0 12px 32px rgba(23, 37, 43, 0.16)',
      },
      keyframes: {
        slideDown: {
          '0%': { opacity: '0', transform: 'translateY(-8px)' },
          '100%': { opacity: '1', transform: 'translateY(0)' },
        },
      },
      animation: {
        slideDown: 'slideDown 150ms ease-out',
      },
    },
  },
  plugins: [],
};
