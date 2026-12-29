/** @type {import('tailwindcss').Config} */
export default {
  content: ['./index.html', './src/**/*.{js,ts,jsx,tsx}'],
  theme: {
    extend: {
      colors: {
        ascend: {
          bg: '#0c0d1e',
          'bg-deep': '#090a17',
          panel: 'rgba(22, 23, 44, 0.62)',
          'panel-hover': 'rgba(30, 32, 58, 0.72)',
          border: 'rgba(255, 255, 255, 0.11)',
          'border-strong': 'rgba(167, 139, 250, 0.35)',
          violet: '#8b5cf6',
          'violet-soft': '#a78bfa',
          cyan: '#38bdf8',
          'cyan-soft': '#67e8f9',
          text: '#f5f6ff',
          muted: '#9ca3c2',
          dim: '#6d7494',
        },
      },
      fontFamily: {
        sans: ['"Plus Jakarta Sans"', 'Inter', 'system-ui', 'sans-serif'],
      },
      boxShadow: {
        glass: '0 8px 32px rgba(0, 0, 0, 0.36)',
        'violet-glow': '0 0 28px rgba(139, 92, 246, 0.32)',
        'cyan-glow': '0 0 28px rgba(56, 189, 248, 0.28)',
      },
      backdropBlur: {
        glass: '18px',
      },
    },
  },
  plugins: [],
};
