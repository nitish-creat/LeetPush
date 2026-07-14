/** @type {import('tailwindcss').Config} */
export default {
  // LeetSync Pro is dark-mode only by design (see SETTINGS.md).
  // We force "class" strategy and apply `dark` on <html> permanently
  // rather than using `media` so the UI never flips with OS theme changes.
  darkMode: 'class',
  content: [
    './src/popup/**/*.{html,js}',
    './src/options/**/*.{html,js}'
  ],
  theme: {
    extend: {
      colors: {
        // Base surfaces — deep space navy, not pure black, so glass layers have something to refract.
        surface: {
          950: '#05070d',
          900: '#0a0e1a',
          800: '#10162a',
          700: '#161d38',
          600: '#1f2748'
        },
        // Accent ramp used for primary actions, links, focus rings.
        accent: {
          400: '#7c9cff',
          500: '#5b7cfa',
          600: '#3f5fe0',
          700: '#3049b8'
        },
        difficulty: {
          easy: '#22c55e',
          medium: '#f59e0b',
          hard: '#ef4444'
        },
        success: '#34d399',
        warning: '#fbbf24',
        danger: '#f87171',
        glass: {
          border: 'rgba(255, 255, 255, 0.08)',
          fill: 'rgba(255, 255, 255, 0.04)'
        }
      },
      backdropBlur: {
        xs: '2px'
      },
      boxShadow: {
        glass: '0 8px 32px 0 rgba(0, 0, 0, 0.37)',
        'glass-inset': 'inset 0 1px 0 0 rgba(255, 255, 255, 0.05)',
        'glow-accent': '0 0 24px -4px rgba(91, 124, 250, 0.45)'
      },
      borderRadius: {
        xl2: '1.25rem'
      },
      fontFamily: {
        sans: [
          'Inter',
          '-apple-system',
          'BlinkMacSystemFont',
          'Segoe UI',
          'Roboto',
          'sans-serif'
        ],
        mono: ['JetBrains Mono', 'Menlo', 'Consolas', 'monospace']
      },
      animation: {
        'pulse-slow': 'pulse 3s cubic-bezier(0.4, 0, 0.6, 1) infinite',
        'fade-in': 'fadeIn 0.2s ease-out'
      },
      keyframes: {
        fadeIn: {
          '0%': { opacity: '0', transform: 'translateY(4px)' },
          '100%': { opacity: '1', transform: 'translateY(0)' }
        }
      }
    }
  },
  plugins: []
};
