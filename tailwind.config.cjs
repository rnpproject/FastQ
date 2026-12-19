/** Shared colors for the POS and owner dashboard Tailwind builds. */
module.exports = {
  theme: {
    extend: {
      colors: {
        ink: '#08274c',
        accent: { DEFAULT: '#0754cf', dark: '#053f9c' },
        blue: {
          50: '#eff5ff',
          100: '#dfedff',
          200: '#c4dcff',
          500: '#4383ed',
          600: '#1762cf',
          700: '#0848ae',
          800: '#053f9c',
        },
        emerald: { 50: '#f0f6f3', 600: '#376b58', 700: '#295643' },
        red: {
          50: '#fcf5f4',
          100: '#f8eae8',
          200: '#efd8d4',
          300: '#dfb9b5',
          600: '#a43d3d',
          700: '#873434',
          800: '#762e2e',
        },
        rose: { 600: '#a43d3d' },
        amber: {
          50: '#faf8f3',
          100: '#f3ede0',
          200: '#e9dfcc',
          300: '#deceae',
          600: '#8a622e',
          700: '#795426',
          800: '#654621',
        },
        indigo: { 50: '#eff5ff', 500: '#46647e' },
      },
    },
  },
};
