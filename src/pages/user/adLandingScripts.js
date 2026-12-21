// 광고 유입 전용 랜딩 원고 (/hello/:slug). 한국어 광고 전용이라 번역하지 않는다.
// clips: 장면 영상(무음·반복). poster 는 영상 첫 프레임과 같은 원본 이미지라 로딩 중에도 끊김 없이 보인다.
// voice: public/landing/<slug>/<voice>.mp3 (ElevenLabs eleven_v4, 캐릭터 보이스)
// sfx: 첫 버튼을 누를 때 내는 효과음. 브라우저가 첫 탭 전에는 소리를 막아서, 이 탭에서 오디오를 깨워 둔다.

const clip = (slug, key, poster = `${key}.webp`) => ({
  video: `/landing/${slug}/${key}.mp4`,
  poster: `/landing/${slug}/${poster}`,
})

export const AD_LANDINGS = {
  miso: {
    characterId: 111,
    name: '정미소',
    title: '정미소 - 초인종이 울렸다',
    alt: '현관문 앞에 서 있는 정미소',
    sfx: 'unlock',
    clips: { door: clip('miso', 'door'), down: clip('miso', 'down'), smile: clip('miso', 'smile') },
    cover: {
      clip: 'door',
      kicker: '저녁 7시 반',
      heading: '초인종이 울렸다.',
      body: ['이 시간에 올 사람은 없는데.', '인터폰 화면에 옆집 여자가 보인다.'],
      button: '문 열어주기',
    },
    intro: [
      { clip: 'door', text: '문을 열자 옆집 정미소가 서 있다. 앞치마도 풀지 않은 채, 발치에는 아직 김이 오르는 반찬통을 내려놓고.' },
      { clip: 'door', voice: 'line1', text: '저기, 오늘 반찬을 좀 많이 했는데… 생각이 나서요.' },
      { clip: 'down', text: '그녀의 집 안이 조용하다. 남편은 오늘도 늦는 모양이다. 말끝을 흐리던 그녀가 시선을 떨군다.' },
      { clip: 'down', voice: 'line2', text: '혼자 먹기 싫어서 그래요. 반찬이 식기 전에.' },
      { clip: 'door', text: '복도 센서등이 꺼졌다. 어두워진 문 앞에서, 그녀가 천천히 고개를 들어 눈을 맞춘다.' },
      { clip: 'door', voice: 'line3', text: '잠깐만, 들어가도 돼요? 오래는 안 있을게요.' },
    ],
    choices: [
      {
        label: '들어오세요',
        steps: [
          { clip: 'smile', voice: 'reply-in', text: '정말요? 다행이다. 그럼 밥만 퍼 주세요. 나머지는 제가 차릴게요.' },
          { clip: 'smile', text: '그녀가 들어서고, 등 뒤로 문이 닫힌다. 이제 집 안에는 둘뿐이다.' },
        ],
      },
      {
        label: '무슨 일 있어요?',
        steps: [
          { clip: 'down', voice: 'reply-why', text: '아니에요, 별일은. 그냥 오늘은 집이 유난히 조용해서요. 목소리 들으니까 좀 낫네요.' },
          { clip: 'door', text: '그렇게 말하면서도 그녀는 돌아서지 않는다. 다음 말을 기다리는 눈이다.' },
        ],
      },
    ],
  },

  dayeon: {
    characterId: 144,
    name: '송다연',
    title: '송다연 - 엄마가 없는 밤',
    alt: '어두운 거실에 서 있는 송다연',
    sfx: 'unlock',
    clips: { d1: clip('dayeon', 'd1'), d2: clip('dayeon', 'd2'), d3: clip('dayeon', 'd3') },
    cover: {
      clip: 'd1',
      kicker: '밤 10시',
      heading: '엄마가 없는 밤.',
      body: ['엄마가 지방에 내려간 수요일.', '집에는 새로 생긴 딸과 나, 둘뿐이다.'],
      button: '현관문 열기',
    },
    intro: [
      { clip: 'd1', text: '거실에 서 있던 다연이 현관 소리에 돌아본다. 기다리고 있던 얼굴이다.' },
      { clip: 'd1', voice: 'line1', text: '왔어요? 엄마 오늘 안 들어온대요.' },
      { clip: 'd2', text: '헐렁한 니트에 짧은 반바지. 다연이 팔짱을 끼고 한 걸음 다가온다.' },
      { clip: 'd2', voice: 'line2', text: '아버님은 왜 맨날 저 피해요? 엄마 있을 때만 말 걸고.' },
      { clip: 'd3', text: '대답을 못 하자, 다연이 입술을 삐죽 내민다.' },
      { clip: 'd3', voice: 'line3', text: '엄마도 없는데, 오늘은 저한테 좀 더 다가와야 되는 거 아니에요?' },
    ],
    choices: [
      {
        label: '가까이 가 줄게',
        steps: [
          { clip: 'd3', voice: 'reply-a', text: '진작 그러지. 제 옆자리 비워놨어요.' },
          { clip: 'd2', text: '다연이 그제야 웃으며 내 손을 소파 쪽으로 잡아끈다.' },
        ],
      },
      {
        label: '이러면 안 돼',
        steps: [
          { clip: 'd3', voice: 'reply-b', text: '치. 엄마한테 말 안 하면 되잖아요.' },
          { clip: 'd3', text: '삐친 척하면서도, 다연은 내 소매를 놓지 않는다.' },
        ],
      },
    ],
  },

  seohee: {
    characterId: 76,
    name: '정서희',
    title: '정서희 - 퇴원 전날 밤',
    alt: '병실에 서 있는 간호사 정서희',
    sfx: null,
    clips: { s1: clip('seohee', 's1'), s2: clip('seohee', 's2'), s3: clip('seohee', 's3') },
    cover: {
      clip: 's1',
      kicker: '새벽 2시, 병동',
      heading: '퇴원 전날 밤.',
      body: ['내일이면 이 병실을 나간다.', '그런데 커튼이 젖혀졌다.'],
      button: '눈 뜨기',
    },
    intro: [
      { clip: 's1', text: '차트를 든 간호사가 침대 옆에 서 있다. 마지막 야간 측정이다.' },
      { clip: 's1', voice: 'line1', text: '깨셨어요? 마지막 측정이에요.' },
      { clip: 's2', text: '차트를 넘기던 손이 멈춘다. 그녀가 차트를 가슴께로 끌어안는다.' },
      { clip: 's2', voice: 'line2', text: '내일 퇴원하신다면서요. 저한테는 왜 말 안 했어요?' },
      { clip: 's3', text: '그녀가 입술을 꾹 다문 채 나를 내려다본다.' },
      { clip: 's3', voice: 'line3', text: '퇴원하신다니까 좀 아쉽네요. 아니, 많이요.' },
    ],
    choices: [
      {
        label: '또 보러 올게요',
        steps: [
          { clip: 's3', voice: 'reply-a', text: '진짜죠? 그 말, 차트에 적어둘 거예요.' },
          { clip: 's3', text: '처음으로, 그녀의 입꼬리가 올라간다.' },
        ],
      },
      {
        label: '저도 아쉬워요',
        steps: [
          { clip: 's2', voice: 'reply-b', text: '그럼 오늘 밤은 제가 옆에 있을게요. 마지막이니까.' },
          { clip: 's2', text: '그녀가 의자를 끌어와 앉는다. 차트는 내려놓은 채로.' },
        ],
      },
    ],
  },
}
