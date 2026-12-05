export type CoachPrompt = {
  label: string;
  text: string;
};

const GENRE_PROMPTS: Record<string, string> = {
  Action: 'How did the action land — were the set pieces legible and genuinely thrilling?',
  Adventure: 'Where did the adventure really take you? Was the journey worth it?',
  Animation: 'What did the animation do that live action could not have done?',
  Comedy: 'Did the comedy actually make you laugh, or did it just try to?',
  Crime: 'Did the film earn its moral ambiguity, or did it take the easy way out?',
  Documentary: 'What did this change your mind about?',
  Drama: 'Which performance carried the emotional weight for you?',
  Family: 'Would you watch this with your family? Who would love it most?',
  Fantasy: 'How fully did the world pull you in?',
  History: 'Did it make the past feel present?',
  Horror: 'Did it get under your skin? What scared you most?',
  Music: 'Did the music become part of the story, or just sit on top of it?',
  Mystery: 'Did the reveal hold up on reflection?',
  Romance: 'Did you believe the chemistry?',
  'Science Fiction': 'What idea stayed with you after the credits?',
  Thriller: 'When did you stop breathing?',
  War: 'What did it say about the cost?',
  Western: 'Did it feel like a new frontier, or a familiar ride?',
  'TV Movie': 'What made this work as a standalone story?',
  'Action & Adventure': 'Which set piece made the trip worthwhile?',
  Kids: 'What would a younger viewer take away from the story?',
  'Sci-Fi & Fantasy': 'Which part of its world felt most believable?',
  'War & Politics': 'Whose perspective shaped the way you understood the conflict?',
  Reality: 'Which moment felt most genuine to you?',
  Talk: 'Which exchange gave you something new to think about?',
  Soap: 'Which character’s storyline kept you coming back?',
};

const UNIVERSAL_PROMPTS: CoachPrompt[] = [
  { label: 'Lasting image', text: 'What stayed with you after the credits?' },
  { label: 'Rewatch', text: 'Would you watch it again? What would you notice the second time?' },
  { label: 'Recommend', text: 'Who should see this, and who should skip it?' },
  { label: 'One line', text: 'Describe the film in one honest line.' },
];

const MOODS = [
  { label: 'Moved', starter: 'I left feeling moved because ' },
  { label: 'Thrilled', starter: 'It thrilled me because ' },
  { label: 'Unsettled', starter: 'It left me unsettled because ' },
  { label: 'Delighted', starter: 'It delighted me because ' },
  { label: 'Bored', starter: 'It lost me because ' },
];

export function getReviewCoach(genres: string[]) {
  const prompts: CoachPrompt[] = [];

  for (const genre of genres.slice(0, 3)) {
    const text = GENRE_PROMPTS[genre];
    if (text) prompts.push({ label: genre, text });
  }

  return {
    prompts: [...prompts, ...UNIVERSAL_PROMPTS.slice(0, 3)].slice(0, 5),
    moods: MOODS,
  };
}
