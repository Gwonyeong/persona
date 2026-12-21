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
    clips: { d1: clip('dayeon', 'd1'), d2: clip('dayeon', 'd2', 'd1.webp'), d3: clip('dayeon', 'd3', 'd1.webp') }, // 세 영상 모두 같은 장면에서 출발
    cover: {
      clip: 'd1',
      kicker: '밤 10시',
      heading: '엄마가 없는 밤.',
      body: ['엄마가 지방에 내려간 수요일.', '집에는 새로 생긴 딸과 나, 둘뿐이다.'],
      button: '현관문 열기',
    },
    intro: [
      { clip: 'd1', text: '거실 불은 꺼져 있고 티비만 소리 없이 켜져 있다. 소파 끝에 앉아 있던 다연이 현관 잠기는 소리에 고개만 돌린다.' },
      { clip: 'd1', voice: 'line1', text: '오셨어요? 엄마는 오늘 안 와요.' },
      { clip: 'd2', text: '헐렁한 니트 하나만 걸친 차림. 내 시선을 느꼈는지, 다연이 니트 끝자락을 무릎 쪽으로 끌어내린다.' },
      { clip: 'd2', voice: 'line2', text: '이거요? 집인데 뭐 어때요.' },
      { clip: 'd1', text: '티비 불빛이 그 애 얼굴 위에서 깜빡인다. 잠깐 망설이던 다연이 입을 연다.' },
      { clip: 'd2', voice: 'line3', text: '밖에서는 아버님이라고 잘 부르는데요, 집에서는 그 말이 안 나와요. 뭐라고 불러야 돼요?' },
    ],
    choices: [
      {
        label: '편하게 불러',
        steps: [
          { clip: 'd3', voice: 'reply-a', text: '진짜요? 그럼 둘만 있을 때는 그냥 편하게 부를게요. 엄마한테는 비밀이에요.' },
          { clip: 'd3', text: '다연이 소파 옆자리를 손바닥으로 툭툭 친다. 앉으라는 뜻이다.' },
        ],
      },
      {
        label: '아버님이라고 해야지',
        steps: [
          { clip: 'd2', voice: 'reply-b', text: '치. 알았어요, 아버님. 근데 그렇게 부르니까 더 이상한 거 알아요?' },
          { clip: 'd3', text: '삐친 척하면서도, 다연은 소파 옆자리를 슬쩍 비켜 준다.' },
        ],
      },
    ],
  },

  seohee: {
    characterId: 76,
    name: '정서희',
    title: '정서희 - 새벽 2시의 병실',
    alt: '병실에 서 있는 간호사 정서희',
    sfx: null,
    clips: { s1: clip('seohee', 's1'), s2: clip('seohee', 's2'), s3: clip('seohee', 's3') },
    cover: {
      clip: 's1',
      kicker: '새벽 2시, 병동',
      heading: '커튼이 젖혀졌다.',
      body: ['회진 시간도 아닌데.', '담당 간호사가 침대 옆에 서 있다.'],
      button: '눈 뜨기',
    },
    intro: [
      { clip: 's1', text: '차트를 든 간호사가 침대 옆에 서 있다. 시선이 차트에서 나에게로 천천히 옮겨 온다.' },
      { clip: 's1', voice: 'line1', text: '깨셨어요? 연구 간호사 정서희입니다. 야간 측정 시간이에요.' },
      { clip: 's2', text: '흰 유니폼 단추 하나가 풀려 있지만, 그녀는 신경 쓰지 않는 얼굴이다. 모니터를 조정하는 손길이 단정하다.' },
      { clip: 's2', voice: 'line2', text: '긴장하지 마세요. 오늘은 측정만 할 거예요.' },
      { clip: 's2', text: '모니터 숫자가 올라가자, 그녀가 잠깐 나를 내려다본다. 표정은 그대로인데 펜을 쥔 손이 멈춘다.' },
      { clip: 's2', voice: 'line3', text: '심박수가 좀 빠르네요. 저 때문은 아니죠?' },
    ],
    choices: [
      {
        label: '선생님 때문이에요',
        steps: [
          { clip: 's3', voice: 'reply-a', text: '그런 말은 차트에 적을 수 없는데. 이번만 못 들은 걸로 할게요.' },
          { clip: 's3', text: '처음으로, 그녀의 입꼬리가 아주 조금 올라간다.' },
        ],
      },
      {
        label: '그냥 긴장돼서요',
        steps: [
          { clip: 's2', voice: 'reply-b', text: '그럼 다행이고요. 오늘 밤은 제가 계속 옆에 있을게요.' },
          { clip: 's3', text: '그녀가 침대 옆 의자를 끌어와 앉는다. 차트는 내려놓은 채로.' },
        ],
      },
    ],
  },
}
