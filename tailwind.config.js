/** @type {import('tailwindcss').Config} */
export default {
  content: ['./index.html', './src/**/*.{js,ts,jsx,tsx}'],
  theme: {
    extend: {
      colors: Object.fromEntries(
        ['bg', 'surface', 'fill', 'label', 'label2', 'sep', 'accent', 'green', 'red', 'orange', 'tint'].map(
          (name) => [name, `var(--${name})`],
        ),
      ),
    },
  },
  plugins: [],
};
