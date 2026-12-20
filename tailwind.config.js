import plugin from 'tailwindcss/plugin'
import defaultTheme from 'tailwindcss/defaultTheme'

// 글자 크기 설정 배율 — .fs-scaled 안에서만 --fs-scale 이 유저 설정값이 되고, 밖에서는 1(기존 크기)이다.
const scaled = (value) => `calc(${value} * var(--fs-scale, 1))`

/** @type {import('tailwindcss').Config} */
export default {
  content: [
    "./index.html",
    "./src/**/*.{js,jsx}",
  ],
  theme: {
    extend: {
      fontSize: Object.fromEntries(
        Object.entries(defaultTheme.fontSize).map(([key, [size, { lineHeight }]]) => [
          key,
          [scaled(size), { lineHeight: lineHeight.endsWith('rem') ? scaled(lineHeight) : lineHeight }],
        ]),
      ),
      animation: {
        'slide-up': 'slide-up 0.3s ease-out',
        'slide-up-input': 'slide-up-input 0.25s ease-out',
        'slide-down': 'slide-down 0.2s ease-out',
        'fade-in': 'fade-in 0.6s ease-out',
      },
      keyframes: {
        'fade-in': {
          '0%': { opacity: '0', transform: 'translateY(6px)' },
          '100%': { opacity: '1', transform: 'translateY(0)' },
        },
        'slide-up': {
          '0%': { transform: 'translateY(100%)' },
          '100%': { transform: 'translateY(0)' },
        },
        'slide-up-input': {
          '0%': { transform: 'translateY(100%)', opacity: '0' },
          '100%': { transform: 'translateY(0)', opacity: '1' },
        },
        'slide-down': {
          '0%': { transform: 'translateY(-100%)', opacity: '0' },
          '100%': { transform: 'translateY(0)', opacity: '1' },
        },
      },
    },
  },
  plugins: [
    // fs-[11px]: 배율을 따르는 글자 크기(10px 아래로는 더 줄이지 않음), sw-12·sh-12: 배율을 따르는 폭·높이
    plugin(({ matchUtilities, theme }) => {
      matchUtilities({ fs: (value) => ({ fontSize: `max(min(${value}, 10px), ${scaled(value)})` }) }, { type: 'length' })
      matchUtilities({
        sw: (value) => ({ width: scaled(value) }),
        sh: (value) => ({ height: scaled(value) }),
      }, { values: theme('spacing') })
    }),
  ],
}

