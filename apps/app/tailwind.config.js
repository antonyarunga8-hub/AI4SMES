/** @type {import('tailwindcss').Config} */
export default {
  content: ['./index.html', './src/**/*.{js,jsx}'],
  darkMode: 'media', // follows the device
  theme: {
    extend: {
      colors: { night: { DEFAULT: '#0A0E17', card: '#121824', side: '#0E1420' } }
    }
  }
};
