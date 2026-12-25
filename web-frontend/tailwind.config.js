/** @type {import('tailwindcss').Config} */
export default {
  content: ['./index.html', './src/**/*.{js,jsx}'],
  theme: {
    extend: {
      colors: {
        brand: {
          DEFAULT: '#2563EB',
          hover: '#1D4ED8',
          light: '#EFF6FF',
        },
        surface: {
          DEFAULT: '#FFFFFF',
          frosted: 'rgba(255,255,255,0.65)',
        },
        ink: {
          primary: '#111827',
          secondary: '#6B7280',
          muted: '#9CA3AF',
        },
        status: {
          Submitted: {
            bg: '#EFF6FF',
            text: '#1D4ED8',
            dot: '#3B82F6',
          },
          Assigned: {
            bg: '#FFF7ED',
            text: '#C2410C',
            dot: '#F97316',
          },
          InProgress: {
            bg: '#FEFCE8',
            text: '#854D0E',
            dot: '#EAB308',
          },
          Resolved: {
            bg: '#F0FDF4',
            text: '#166534',
            dot: '#22C55E',
          },
          Rejected: {
            bg: '#FFF1F2',
            text: '#9F1239',
            dot: '#F43F5E',
          },
        },
      },
      backdropBlur: {
        glass: '12px',
      },
      boxShadow: {
        glass: '0 4px 24px 0 rgba(0,0,0,0.08), inset 0 1px 0 rgba(255,255,255,0.6)',
        card: '0 1px 4px 0 rgba(0,0,0,0.06)',
        panel: '0 8px 32px 0 rgba(0,0,0,0.10)',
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
      backgroundImage: {
        'gradient-radial': 'radial-gradient(ellipse at center, var(--tw-gradient-stops))',
      },
    },
  },
  plugins: [],
};
