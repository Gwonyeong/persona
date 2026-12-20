// Reuse the line icons already used by Home and StoryGridCard.
const paths = {
  search: <><circle cx="11" cy="11" r="8" /><path d="m21 21-4.35-4.35" /></>,
  filter: <><path d="M4 7h9" /><path d="M19 7h1" /><circle cx="16" cy="7" r="3" /><path d="M4 17h1" /><path d="M11 17h9" /><circle cx="8" cy="17" r="3" /></>,
  chevron: <polyline points="9 18 15 12 9 6" />,
  back: <polyline points="15 18 9 12 15 6" />,
  close: <><path d="m18 6-12 12" /><path d="m6 6 12 12" /></>,
  notifications: <><path d="M6 8a6 6 0 0 1 12 0c0 7 3 9 3 9H3s3-2 3-9" /><path d="M10.3 21a1.94 1.94 0 0 0 3.4 0" /></>,
  pass: <path d="M12 2l2.39 4.84 5.34.78-3.86 3.77.91 5.31L12 14.27l-4.78 2.51.91-5.31L4.27 7.7l5.34-.78L12 2z" />,
}

export default function HomeIcon({ name, className = '' }) {
  return (
    <svg aria-hidden="true" width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" className={className}>
      {paths[name]}
    </svg>
  )
}
