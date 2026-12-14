import { useState } from 'react'

export default function RecapAvatar({ character }) {
  const [failedUrl, setFailedUrl] = useState(null)
  return <span className="recap-avatar" aria-hidden="true">
    {character.profileImage && failedUrl !== character.profileImage
      ? <img src={character.profileImage} alt="" loading="lazy" onError={() => setFailedUrl(character.profileImage)} />
      : <span>{Array.from(character.name)[0] || '?'}</span>}
  </span>
}
