// 광고 유입 전용 랜딩 원고 (/hello/:slug). 한국어 광고 전용이라 번역하지 않는다.
// clips: 장면 영상(무음·반복). poster 는 영상 첫 프레임과 같은 원본 이미지라 로딩 중에도 끊김 없이 보인다.
// voice: public/landing/<slug>/<voice>.mp3 (ElevenLabs eleven_v4, 캐릭터 보이스)
// header: 들어오자마자 위에 뜨는 시간·상황 한 줄 (표지 화면은 없다 — 12-22: 표지에서 63% 이탈)
// scenes: 장면마다 짧은 지문·대사 뒤에 선택지. 고른 반응을 보여 주고 다음 장면으로 이어진다.
//   선택한 사람은 90% 이상 끝까지 보므로 첫 선택지를 5초 안에 띄운다. 마지막 장면의 반응이 끝나면 CTA.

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
    clips: { door: clip('miso', 'door'), down: clip('miso', 'down'), smile: clip('miso', 'smile') },
    header: { kicker: '저녁 7시 반', heading: '초인종이 울렸다.' },
    scenes: [
      {
        steps: [
          { clip: 'door', text: '문을 열자 옆집 정미소가 서 있다. 앞치마도 풀지 않은 채, 손에는 김이 오르는 반찬통.' },
          { clip: 'door', voice: 'line1', text: '저기, 오늘 반찬을 좀 많이 했는데… 생각이 나서요.' },
        ],
        choices: [
          { label: '와… 이걸 저 주려고요? 감동인데요 ㅎㅎ', steps: [{ clip: 'smile', text: '반찬통을 받아 들자, 그녀의 손끝이 내 손에 잠깐 닿았다가 떨어진다.' }] },
          { label: '어? 이 시간에 웬일이세요…?', steps: [{ clip: 'door', text: '그녀가 웃으며 고개를 젓는다. 그런데 돌아갈 생각은 없어 보인다.' }] },
        ],
      },
      {
        steps: [
          { clip: 'down', text: '그녀의 집 안이 조용하다. 남편은 오늘도 늦는 모양이다. 말끝을 흐리던 그녀가 시선을 떨군다.' },
          { clip: 'down', voice: 'line2', text: '혼자 먹기 싫어서 그래요. 반찬이 식기 전에.' },
        ],
        choices: [
          { label: '그럼… 같이 먹을래요? 저도 혼자 먹을 참이었어요', steps: [{ clip: 'smile', text: '그녀의 눈이 커진다. 대답 대신, 앞치마 끈을 천천히 푼다.' }] },
          { label: '남편분은 아직 안 들어오셨어요?', steps: [{ clip: 'down', text: '그녀가 대답 대신 어깨를 으쓱한다. 그 순간 복도 센서등이 꺼졌다.' }] },
        ],
      },
      {
        steps: [
          { clip: 'door', text: '어두워진 문 앞에서, 그녀가 천천히 고개를 들어 눈을 맞춘다.' },
          { clip: 'door', voice: 'line3', text: '잠깐만, 들어가도 돼요? 오래는 안 있을게요.' },
        ],
        choices: [
          {
            label: '얼른 들어와요, 밖에 추운데 ㅎㅎ',
            steps: [
              { clip: 'smile', voice: 'reply-in', text: '정말요? 다행이다. 그럼 밥만 퍼 주세요. 나머지는 제가 차릴게요.' },
              { clip: 'smile', text: '그녀가 들어서고, 등 뒤로 문이 닫힌다. 이제 집 안에는 둘뿐이다.' },
            ],
          },
          {
            label: '괜찮아요? 오늘 표정이 좀 안 좋아 보여요',
            steps: [
              { clip: 'down', voice: 'reply-why', text: '아니에요, 별일은. 그냥 오늘은 집이 유난히 조용해서요. 목소리 들으니까 좀 낫네요.' },
              { clip: 'door', text: '그렇게 말하면서도 그녀는 돌아서지 않는다. 다음 말을 기다리는 눈이다.' },
            ],
          },
        ],
      },
    ],
  },

  dayeon: {
    characterId: 144,
    name: '송다연',
    title: '송다연 - 엄마가 없는 밤',
    alt: '어두운 거실에 서 있는 송다연',
    clips: { d1: clip('dayeon', 'd1'), d2: clip('dayeon', 'd2'), d3: clip('dayeon', 'd3') },
    header: { kicker: '밤 10시', heading: '엄마가 없는 밤.' },
    scenes: [
      {
        steps: [
          { clip: 'd1', text: '엄마가 지방에 내려간 수요일. 현관 소리에 거실에 있던 다연이 돌아본다. 기다리고 있던 얼굴이다.' },
          { clip: 'd1', voice: 'line1', text: '왔어요? 엄마 오늘 안 들어온대요.' },
        ],
        choices: [
          { label: '밥은 먹었어? 배고프면 뭐 시켜줄까?', steps: [{ clip: 'd1', text: '다연이 대답 대신 소파를 툭툭 친다. 옆에 앉으라는 뜻이다.' }] },
          { label: '늦었다, 얼른 들어가서 자~', steps: [{ clip: 'd2', text: '다연이 코웃음을 친다. 방으로 들어갈 생각은 전혀 없어 보인다.' }] },
        ],
      },
      {
        steps: [
          { clip: 'd2', text: '헐렁한 니트에 짧은 반바지. 다연이 팔짱을 끼고 한 걸음 다가온다.' },
          { clip: 'd2', voice: 'line2', text: '아버님은 왜 맨날 저 피해요? 엄마 있을 때만 말 걸고.' },
        ],
        choices: [
          { label: '에이, 내가 언제 피했다고 그래…', steps: [{ clip: 'd2', text: '거짓말. 다연의 눈이 그렇게 말한다. 한 걸음 더 다가온다.' }] },
          { label: '솔직히… 너 보면 자꾸 신경 쓰여서 그래', steps: [{ clip: 'd3', text: '다연의 눈이 동그래진다. 그러다 천천히 웃음이 번진다.' }] },
        ],
      },
      {
        steps: [
          { clip: 'd3', text: '대답을 기다리던 다연이 입술을 삐죽 내민다.' },
          { clip: 'd3', voice: 'line3', text: '엄마도 없는데, 오늘은 저한테 좀 더 다가와야 되는 거 아니에요?' },
        ],
        choices: [
          {
            label: '알았어 알았어, 옆에 앉을게 ㅎㅎ',
            steps: [
              { clip: 'd3', voice: 'reply-a', text: '진작 그러지. 제 옆자리 비워놨어요.' },
              { clip: 'd2', text: '다연이 그제야 웃으며 내 손을 소파 쪽으로 잡아끈다.' },
            ],
          },
          {
            label: '다연아… 우리 이러면 안 되는 거 알잖아',
            steps: [
              { clip: 'd3', voice: 'reply-b', text: '치. 엄마한테 말 안 하면 되잖아요.' },
              { clip: 'd3', text: '삐친 척하면서도, 다연은 내 소매를 놓지 않는다.' },
            ],
          },
        ],
      },
    ],
  },

  seohee: {
    characterId: 76,
    name: '정서희',
    title: '정서희 - 퇴원 전날 밤',
    alt: '병실에 서 있는 간호사 정서희',
    clips: { s1: clip('seohee', 's1'), s2: clip('seohee', 's2'), s3: clip('seohee', 's3') },
    header: { kicker: '새벽 2시, 병동', heading: '퇴원 전날 밤.' },
    scenes: [
      {
        steps: [
          { clip: 's1', text: '커튼이 젖혀진다. 차트를 든 간호사가 침대 옆에 서 있다. 마지막 야간 측정이다.' },
          { clip: 's1', voice: 'line1', text: '깨셨어요? 마지막 측정이에요.' },
        ],
        choices: [
          { label: '아 네… 팔 여기 드리면 돼요?', steps: [{ clip: 's1', text: '그녀가 혈압계를 감는다. 손끝이 평소보다 조금 오래 머문다.' }] },
          { label: '간호사님 기다리느라 못 잤어요 ㅎㅎ', steps: [{ clip: 's2', text: '그녀가 피식 웃는다. 거짓말, 하고 입모양만 움직인다. 그래도 싫지는 않은 얼굴이다.' }] },
        ],
      },
      {
        steps: [
          { clip: 's2', text: '차트를 넘기던 손이 멈춘다. 그녀가 차트를 가슴께로 끌어안는다.' },
          { clip: 's2', voice: 'line2', text: '내일 퇴원하신다면서요. 저한테는 왜 말 안 했어요?' },
        ],
        choices: [
          { label: '간호사님 슬퍼하는 얼굴 보기 싫어서요 ㅠㅠ…', steps: [{ clip: 's3', text: '그녀가 고개를 돌린다. 차트를 쥔 손에 힘이 들어간다.' }] },
          { label: '어… 당연히 알고 계신 줄 알았죠…', steps: [{ clip: 's2', text: '그녀가 차트로 내 팔을 톡 친다. 서운하다는 뜻이다.' }] },
        ],
      },
      {
        steps: [
          { clip: 's3', text: '그녀가 입술을 꾹 다문 채 나를 내려다본다.' },
          { clip: 's3', voice: 'line3', text: '퇴원하신다니까 좀 아쉽네요. 아니, 많이요.' },
        ],
        choices: [
          {
            label: '퇴원해도 꼭 보러 올게요. 약속해요',
            steps: [
              { clip: 's3', voice: 'reply-a', text: '진짜죠? 그 말, 차트에 적어둘 거예요.' },
              { clip: 's3', text: '처음으로, 그녀의 입꼬리가 올라간다.' },
            ],
          },
          {
            label: '저도요… 사실 퇴원하기 싫어요',
            steps: [
              { clip: 's2', voice: 'reply-b', text: '그럼 오늘 밤은 제가 옆에 있을게요. 마지막이니까.' },
              { clip: 's2', text: '그녀가 의자를 끌어와 앉는다. 차트는 내려놓은 채로.' },
            ],
          },
        ],
      },
    ],
  },
}
