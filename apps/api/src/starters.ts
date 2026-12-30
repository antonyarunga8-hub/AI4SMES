/** Suggestions for a first 90-day plan. They name no facts about the business, only what it could write about. */
type Idea = [name: string, format: string, direction: string];

export const THEMES = ['Get known: who you are and what you offer', 'Build trust: show how you work and what customers say', 'Win customers: clear offers and easy next steps'];

export const OBJECTIVES = [
  'Say who you are and whom you help', 'Show your most important product or service', 'Answer the questions people ask first', 'Show the people behind the business',
  'Show how you work', 'Share what customers really said, with their permission', 'Teach something useful', 'Compare the choices a customer has, fairly',
  'Make one clear offer', 'Explain how to order or book', 'Remove the last doubts', 'Invite earlier customers back', 'Look at what worked, and plan the next 90 days'
];

const IDEAS: Idea[][] = [
  [
    ['Introduce the business', 'image', 'A photo of your place or team. Say what you do in one sentence.'],
    ['Your most popular product or service', 'image', 'One clear photo. Say who it is for.'],
    ['Why the business was started', 'text', 'Two or three honest sentences from the founder.'],
    ['A question people often ask', 'carousel', 'The question first, then a short answer.'],
    ['Meet someone from the team', 'image', 'A portrait, with their agreement. Say what they like about the work.'],
    ['A look behind the scenes', 'short_video', '15 to 30 seconds of everyday work. Add subtitles.'],
    ['Where and when to find you', 'image', 'Address, opening hours and how to get in touch.'],
    ['Three things customers should know', 'carousel', 'One thing on each picture, in few words.'],
    ['What makes your work different', 'text', 'One difference you can prove.'],
    ['A day in the business', 'story', 'Four or five moments from morning to evening.'],
    ['Ask people what they need', 'story', 'One question that is easy to answer.'],
    ['How you choose your materials or partners', 'image', 'Show one real example.'],
    ['Something you are proud of', 'image', 'A finished piece of work, with permission if it belongs to a customer.'],
    ['Explain a word from your trade', 'text', 'Use words a newcomer understands.'],
    ['Thank the people who follow you', 'text', 'Short and personal.']
  ],
  [
    ['How an order runs, step by step', 'carousel', 'One step on each picture, from the first contact to the end.'],
    ['What a customer said', 'image', 'Only real words, and only with permission.'],
    ['A useful tip', 'short_video', 'One tip that helps at once. Add subtitles.'],
    ['A mistake people often make', 'text', 'Explain it kindly, and say how to avoid it.'],
    ['Before and after', 'image', 'Two photos from the same place, with permission.'],
    ['How you check your quality', 'short_video', 'Show one real check.'],
    ['Two choices compared', 'carousel', 'Say honestly when each one fits.'],
    ['A checklist to keep', 'infographic', 'Five to seven short points.'],
    ['Answer a critical question', 'text', 'Name the doubt, then answer it openly.'],
    ['How a project went', 'article', 'The task, the way and the result, with permission.'],
    ['What you learned recently', 'text', 'Something real, even if it is small.'],
    ['Look after it so it lasts', 'carousel', 'Three simple steps.'],
    ['Your answer to a customer’s message', 'story', 'Leave out names and personal details.'],
    ['The tools you work with', 'image', 'Show them, and say what they are for.'],
    ['Ask for experiences', 'story', 'Ask customers what helped them most.']
  ],
  [
    ['One clear offer', 'image', 'Say what is included, what it costs and until when.'],
    ['How to order or book', 'carousel', 'The steps, with the last one as a request.'],
    ['For whom this is right, and for whom not', 'text', 'Honest limits build trust.'],
    ['What is included', 'infographic', 'A simple list, without small print.'],
    ['Common doubts, answered', 'carousel', 'One doubt on each picture.'],
    ['Free places or stock', 'story', 'Only what is true today.'],
    ['Invite earlier customers back', 'newsletter', 'Write only to people who agreed to hear from you.'],
    ['Show it in use', 'short_video', '15 to 30 seconds. Add subtitles.'],
    ['Ask for a recommendation', 'text', 'Say whom you can help best.'],
    ['A small first step', 'image', 'Something easy to try, such as a short call or a sample.'],
    ['What happens after the order', 'text', 'Say what customers can expect, and when.'],
    ['Payment and delivery explained', 'carousel', 'Only what you really offer.'],
    ['A reminder of your offer', 'story', 'Name the last day.'],
    ['Questions from this week', 'story', 'Collect them, and answer them together.'],
    ['Thank new customers', 'image', 'A photo of your team or your work.']
  ]
];

export const DAYS = 90;

/** One idea for each chosen weekday of the 90 days, on the chosen channels in turn. Weekdays count from Sunday, 0. */
export function suggest(startsOn: Date, weekdays: number[], channels: string[]) {
  const used = [0, 0, 0];
  const posts: { name: string; channel: string; format: string; direction: string; plannedOn: Date }[] = [];
  for (let n = 0; n < DAYS; n += 1) {
    const plannedOn = new Date(+startsOn + n * 86_400_000);
    if (!weekdays.includes(plannedOn.getUTCDay())) continue;
    const month = Math.floor(n / 30);
    const [name, format, direction] = IDEAS[month][used[month] % IDEAS[month].length];
    used[month] += 1;
    posts.push({ name, format, direction, plannedOn, channel: channels[posts.length % channels.length] });
  }
  return posts;
}
