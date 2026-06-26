/** @type {import('tailwindcss').Config} */
export default {
  content: [
    "./index.html",
    "./src/**/*.{js,ts,jsx,tsx}",
  ],
  theme: {
    extend: {
      fontFamily: {
        sans: ['"Plus Jakarta Sans"', "ui-sans-serif", "system-ui", "sans-serif"],
      },
      borderRadius: {
        "3xl": "2rem",
        "4xl": "2.5rem",
      },
      colors: {
        bento: {
          bg: "#F7F2FA",
          text: "#1D1B20",
          primary: "#6750A4",
          secondary: "#E8DEF8",
          accent: "#D0BCFF",
          surface: "#F3EDF7",
          border: "#CAC4D0",
          "card-bg": "#EADDFF",
        },
      },
    },
  },
  plugins: [],
};
