/**
 * Demo content for `npm run seed`. All text is original. Bodies are assembled from a
 * unique lede plus four paragraphs from the category pool, so each is well over 200 words.
 */

export interface SeedCategory {
  name: string;
  slug: string;
  aiLabel: string;
  description: string;
}

/** Aligned 1:1 with the AI model labels (docs/06-ai-component.md). */
export const SEED_CATEGORIES: readonly SeedCategory[] = [
  {
    name: 'Business',
    slug: 'business',
    aiLabel: 'business',
    description: 'Companies, markets, work and the people who run small shops.',
  },
  {
    name: 'Entertainment',
    slug: 'entertainment',
    aiLabel: 'entertainment',
    description: 'Film, music, television, books and the culture around them.',
  },
  {
    name: 'Politics',
    slug: 'politics',
    aiLabel: 'politics',
    description: 'Policy, elections and how decisions get made.',
  },
  {
    name: 'Sport',
    slug: 'sport',
    aiLabel: 'sport',
    description: 'Matches, athletes, clubs and the communities around them.',
  },
  {
    name: 'Technology',
    slug: 'tech',
    aiLabel: 'tech',
    description: 'Software, hardware, AI and the tools people build with.',
  },
];

export interface SeedArticle {
  key: string;
  category: string; // category slug
  writer: string; // writer email
  title: string;
  excerpt: string | null;
  lede: string;
  heading: string;
  tags: string[];
}

const W1 = 'writer1@sonder.test';
const W2 = 'writer2@sonder.test';
const W3 = 'writer3@sonder.test';

/** Shared paragraphs per category; each article uses four of them in rotation. */
export const PARAGRAPH_POOLS: Record<string, readonly string[]> = {
  business: [
    'Owners we spoke to describe the same pattern. A good month is followed by a slow one, and the slow one decides whether the shop survives the year. Most of them keep a paper notebook next to the till, because the software they pay for tells them what happened last week but rarely what will happen next.',
    'Rent is the number that keeps coming up. In many neighbourhoods it has risen faster than prices on the menu or the shelf, so margins that once looked comfortable now leave little room for a broken fridge or a late supplier. Several owners have started sharing deliveries with neighbours to cut costs.',
    'Customers notice the small things. A handwritten note on a receipt, a regular who is greeted by name, a staff member who stays long enough to learn the stock. Those details are hard to measure, and harder to copy, which is why independent businesses still compete with chains that can undercut them on price.',
    'Banks have become more cautious with small loans, and that changes how people grow. Instead of opening a second branch, owners add a delivery window, a weekend market stall or a short evening class. Growth happens in small, reversible steps, and each step is tested before the next one is taken.',
    'Hiring remains the hardest part. Wages have gone up, which workers welcome, but many owners say training is where they lose the most time. The shops that keep staff longest tend to share decisions, publish the rota early, and explain why prices change rather than simply passing on the bill.',
  ],
  entertainment: [
    'Audiences have more choice than ever, and that has changed how people talk about what they watch. Instead of one show everyone saw on the same night, there are dozens of smaller conversations happening at once. Word of mouth still matters most, but it now travels through group chats rather than office kitchens.',
    'Small venues carry much of the weight. They are where new performers learn to hold a room, where a band works out which songs land, and where a local audience decides who is worth following. Several of these rooms have closed in recent years, and the ones that remain are often run by volunteers.',
    'Critics have a different job than they did a decade ago. Fewer people read a review to decide whether to buy a ticket. More read it after the fact, to find language for something they already felt. The best reviews now feel less like verdicts and more like a conversation with the reader.',
    'Behind every release is a long chain of people whose names rarely appear in headlines: editors, sound mixers, set builders, translators. Many of them work project to project, and the gaps between jobs can be long. Their stories explain a lot about why some productions feel finished and others feel rushed.',
    'Festivals remain the place where reputations are made. A film that plays well to a tired audience late in the week can find a distributor overnight. A debut album performed in a tent can travel further than any marketing plan. The atmosphere is hard to fake, and audiences can tell when it is real.',
  ],
  politics: [
    'Local councils make more decisions that shape daily life than most voters realise. Bin collections, bus routes, planning permission and school places are all decided in meetings that are technically public but rarely attended. Turnout in local elections stays low, even though the effects of those votes are felt every morning.',
    'Consultations are meant to give residents a voice, but many people say they only hear about them after the deadline has passed. Councillors admit the process can feel like a box being ticked. Some areas are experimenting with citizens assemblies, where a randomly chosen group spends several weekends studying one question.',
    'Budgets tell the real story. Promises made during a campaign are tested when money is divided between departments, and the trade-offs are rarely simple. Funding one service usually means delaying another, and the people affected by the delay are often the ones least likely to attend a public meeting.',
    'Trust in institutions rises and falls with how openly decisions are explained. When officials publish the reasoning behind a choice, including the options they rejected, residents are more willing to accept an outcome they disagree with. When decisions arrive without explanation, even good ones are met with suspicion.',
    'Young voters are often described as disengaged, but surveys suggest the opposite. Many are deeply involved in single issues, from housing to climate, and organise effectively online. What they report is a gap between that energy and the formal process, which can feel slow, distant and designed for someone else.',
  ],
  sport: [
    'Grassroots clubs depend on volunteers who mark pitches, wash kits and drive players to away games. Many of those volunteers are parents who stay long after their own children have stopped playing. When they step back, clubs often struggle to replace them, and some teams fold for want of a coach rather than players.',
    'Training has become more scientific at every level. Amateur runners track their heart rate and sleep, and youth teams now talk about load management. Coaches welcome the data, but several warned that numbers can crowd out the simple enjoyment that keeps people playing past their teenage years.',
    'Supporters describe matchday as a ritual as much as a contest. The same seat, the same walk to the ground, the same conversation with the same neighbour. Results matter, but the routine is what people miss most when it is taken away, and what draws them back after a losing season.',
    "Women's sport has grown quickly, with record crowds and new broadcast deals. Players say the change is welcome but uneven. Facilities, medical support and pay still lag behind in many clubs, and the gains made at the top have not yet reached the local leagues where most players begin.",
    'Injuries are part of every career, and recovery is as much mental as physical. Athletes talk about the long weeks of rehabilitation, the fear of the first full-contact session, and the patience needed to trust a repaired body again. Clubs are slowly investing in the psychological side of that process.',
  ],
  tech: [
    'Most software is maintained, not written. The exciting part of a project is the first few months, but the long years afterwards decide whether it is useful. Teams that last tend to write down why they made a decision, not only what they decided, so the next person can change it safely.',
    'Machine learning tools are now part of ordinary products, often in ways users do not notice. A search box that understands a typo, a photo app that groups faces, a form that suggests a category. The best of these features stay in the background and let people overrule them easily.',
    'Privacy is a design choice, not a setting. Engineers we spoke to said the simplest protection is to collect less in the first place. Data that is never stored cannot leak, cannot be subpoenaed and does not need to be secured. That principle is easy to agree with and harder to follow under deadline.',
    'Open source underpins almost every modern application, yet many critical libraries are maintained by a handful of volunteers. When one of them burns out, the effects can ripple across thousands of companies. Some firms now pay maintainers directly, but the arrangement is still the exception rather than the rule.',
    'Accessibility work often improves a product for everyone. Clear labels, readable contrast and keyboard support help people in a hurry as much as people using assistive technology. Teams that test with real users early tend to find problems that no automated checker would flag, and fix them before they are expensive.',
  ],
};

export const SEED_PUBLISHED: readonly SeedArticle[] = [
  // Business
  {
    key: 'biz-corner-shop',
    category: 'business',
    writer: W3,
    title: 'What keeps a corner shop open',
    excerpt: 'Three owners on rent, regulars and the notebook by the till.',
    lede: 'The corner shop on Alder Street has changed hands twice in ten years, and the current owner says the secret is not stock or price but timing. She opens an hour earlier than the supermarket and closes an hour later, and in those two hours she makes most of her profit.',
    heading: 'Margins and mornings',
    tags: ['Small Business', 'Retail', 'Rent'],
  },
  {
    key: 'biz-bakery-cooperative',
    category: 'business',
    writer: W3,
    title: 'The bakery that became a co-operative',
    excerpt: null,
    lede: 'When the founder of a busy neighbourhood bakery decided to retire, she did not sell to the highest bidder. She sold to her staff. Two years later the eight bakers who own it share the profits, the early shifts and the arguments about which bread to drop from the menu.',
    heading: 'Owning the early shift',
    tags: ['Co-operatives', 'Food', 'Small Business'],
  },
  {
    key: 'biz-four-day-week',
    category: 'business',
    writer: W1,
    title: 'A four-day week, one year on',
    excerpt: 'A design studio tried it. Here is what changed and what did not.',
    lede: 'A twelve-person design studio moved to a four-day week last spring, expecting either a productivity miracle or a quiet return to the old schedule. Neither happened. Instead the team found that meetings shrank, Fridays became sacred, and clients adjusted far more quickly than anyone had feared.',
    heading: 'Fewer days, fewer meetings',
    tags: ['Work', 'Productivity', 'Hiring'],
  },
  {
    key: 'biz-market-stalls',
    category: 'business',
    writer: W3,
    title: 'Why market stalls are a test bed for new brands',
    excerpt: null,
    lede: 'Before a small sauce company signed its first supermarket contract, it spent three years at a Saturday market. The founders say the stall taught them more than any survey: which labels people picked up, which flavours they came back for, and which price made them hesitate.',
    heading: 'Learning in public',
    tags: ['Startups', 'Food', 'Retail'],
  },
  {
    key: 'biz-repair-cafes',
    category: 'business',
    writer: W1,
    title: 'Repair cafés and the economics of fixing things',
    excerpt:
      'Volunteers mend toasters for free. Local repair shops say it helps them.',
    lede: "Every second Sunday a church hall fills with broken lamps, torn jackets and silent radios. Volunteers fix what they can for free. Surprisingly, the town's two paid repair shops say the events bring them more business, because people who learn that things can be fixed start looking for someone to fix them.",
    heading: 'Fixing as a habit',
    tags: ['Sustainability', 'Small Business', 'Community'],
  },
  {
    key: 'biz-late-invoices',
    category: 'business',
    writer: W3,
    title: 'Late invoices are quietly sinking freelancers',
    excerpt: null,
    lede: 'Ask a freelancer about their biggest worry and the answer is rarely finding work. It is getting paid for work already done. Invoices that drift past sixty or ninety days turn healthy businesses into anxious ones, and many freelancers say they now ask for deposits they once felt too awkward to request.',
    heading: 'Waiting to be paid',
    tags: ['Freelancing', 'Work', 'Cash Flow'],
  },
  // Entertainment
  {
    key: 'ent-small-venues',
    category: 'entertainment',
    writer: W1,
    title: 'The small rooms where bands learn to play',
    excerpt:
      'Grassroots venues are closing. The musicians they trained are worried.',
    lede: 'The back room of the Lantern holds ninety people if nobody moves. For twenty years it has hosted bands on their first tour, poets on their first reading and comedians on their first terrible night. The owners say the room survives on goodwill, a reliable boiler and a bar that never closes early.',
    heading: 'Ninety people and a boiler',
    tags: ['Music', 'Live Venues', 'Community'],
  },
  {
    key: 'ent-subtitles',
    category: 'entertainment',
    writer: W2,
    title: 'Everyone watches with subtitles now',
    excerpt: null,
    lede: 'Subtitles used to be something you switched on for a foreign film. Now many viewers leave them on for everything. Sound mixers, translators and directors explain why dialogue has become harder to hear, why audiences stopped minding, and how the habit is quietly changing the way scripts are written.',
    heading: 'Reading the room',
    tags: ['Film', 'Television', 'Accessibility'],
  },
  {
    key: 'ent-library-book-club',
    category: 'entertainment',
    writer: W3,
    title: 'Inside the library book club with a waiting list',
    excerpt:
      'Forty readers, one novel a month and no rule against disagreeing.',
    lede: 'A public library book club that started with six members now has a waiting list of thirty. The librarian who runs it credits two rules: every book must be available free from the library, and nobody is allowed to say they hated a book without reading a passage aloud to explain why.',
    heading: 'Two simple rules',
    tags: ['Books', 'Libraries', 'Community'],
  },
  {
    key: 'ent-festival-volunteers',
    category: 'entertainment',
    writer: W1,
    title: 'A weekend with the volunteers who run a festival',
    excerpt: null,
    lede: 'The headliners get the posters, but the festival runs on four hundred volunteers who sort recycling, staff the gates and talk lost teenagers through finding their friends. Many come back every year. They describe the weekend less as unpaid work and more as a reunion that happens to involve a lot of mud.',
    heading: 'Behind the gates',
    tags: ['Festivals', 'Music', 'Volunteering'],
  },
  {
    key: 'ent-local-radio',
    category: 'entertainment',
    writer: W2,
    title: 'Local radio refuses to fade out',
    excerpt: 'Community stations are finding new listeners online.',
    lede: 'A community radio station broadcasting from a converted shipping container has more listeners than ever, most of them streaming online from other cities. Presenters say the appeal is simple. Every show is made by someone who cares about one thing, whether that is jazz, gardening or the history of the local football club.',
    heading: 'Small station, wide reach',
    tags: ['Radio', 'Music', 'Community'],
  },
  {
    key: 'ent-film-restoration',
    category: 'entertainment',
    writer: W2,
    title: 'Saving old films one frame at a time',
    excerpt: null,
    lede: 'In a cold room below a university archive, a small team is restoring films that have not been seen in decades. Some reels arrive shrunken or stuck together. The work is slow, careful and often frustrating, but each finished restoration is screened for free, and the audiences keep getting bigger.',
    heading: 'The cold room',
    tags: ['Film', 'Archives', 'History'],
  },
  // Politics
  {
    key: 'pol-citizens-assembly',
    category: 'politics',
    writer: W1,
    title: 'What happened when a town asked fifty strangers to decide',
    excerpt: 'A citizens assembly on traffic surprised its organisers.',
    lede: 'Fifty residents, chosen at random, spent four weekends studying traffic in the town centre. They heard from shop owners, cyclists, bus drivers and engineers. Their final recommendations were bolder than anything the council had proposed, and the council, to the surprise of many, accepted most of them.',
    heading: 'Four weekends of evidence',
    tags: ['Local Government', 'Democracy', 'Transport'],
  },
  {
    key: 'pol-bus-routes',
    category: 'politics',
    writer: W1,
    title: 'Who decides where the buses go',
    excerpt: null,
    lede: "A route change that adds ten minutes to a commute can reshape someone's week. Yet most riders never see the process behind it. Transport officers, councillors and campaigners explain how routes are drawn, why data from ticket machines carries so much weight, and where passengers can still make a difference.",
    heading: 'Lines on a map',
    tags: ['Transport', 'Local Government', 'Cities'],
  },
  {
    key: 'pol-young-voters',
    category: 'politics',
    writer: W2,
    title: 'Young voters are not apathetic, they are busy',
    excerpt: 'Turnout is low. Engagement is not. The gap is the process.',
    lede: 'At a student union debate on housing, the room was full an hour before it started. At the local election two weeks later, turnout among the same age group was under a third. Students we interviewed said the difference was not interest but trust that voting would change anything they cared about.',
    heading: 'Full rooms, empty booths',
    tags: ['Elections', 'Youth', 'Housing'],
  },
  {
    key: 'pol-council-budget',
    category: 'politics',
    writer: W3,
    title: 'Reading a council budget without falling asleep',
    excerpt: null,
    lede: 'A council budget can run to three hundred pages, most of it tables. But hidden in those tables are the decisions that matter: how many libraries stay open on Sundays, how often roads are gritted, how long a family waits for support. A former finance officer shows where to look first.',
    heading: 'Where the money goes',
    tags: ['Local Government', 'Budgets', 'Public Services'],
  },
  {
    key: 'pol-open-data',
    category: 'politics',
    writer: W2,
    title: 'Open data promised transparency. Did it deliver?',
    excerpt: 'Spreadsheets were published. Fewer people read them than hoped.',
    lede: 'A decade ago many governments began publishing spending data as spreadsheets, promising a new era of transparency. Journalists and volunteers did find stories in them. But officials admit that many datasets went stale, and that publishing information is not the same as explaining it to the people it affects.',
    heading: 'Published is not explained',
    tags: ['Open Data', 'Transparency', 'Democracy'],
  },
  {
    key: 'pol-planning-meetings',
    category: 'politics',
    writer: W3,
    title: 'An evening at the planning committee',
    excerpt: null,
    lede: 'The planning committee meets on Tuesday evenings in a room with fluorescent lights and a temperamental microphone. Over four hours it approved a school extension, rejected a block of flats and deferred a decision on a car park. Only nine members of the public stayed until the end.',
    heading: 'Four hours, three decisions',
    tags: ['Planning', 'Local Government', 'Housing'],
  },
  // Sport
  {
    key: 'sport-sunday-league',
    category: 'sport',
    writer: W1,
    title: 'The Sunday league team that refused to fold',
    excerpt: 'No sponsor, one set of goalposts and a waiting list of players.',
    lede: 'Three seasons ago the Riverside Rovers had eleven players, no sponsor and a pitch that flooded every February. Today they run two adult teams and a walking football group. The club secretary credits one decision: they stopped trying to win the league and started trying to make Sunday mornings the best part of the week.',
    heading: 'Winning something else',
    tags: ['Football', 'Grassroots', 'Community'],
  },
  {
    key: 'sport-parkrun',
    category: 'sport',
    writer: W2,
    title: 'Why thousands run five kilometres every Saturday',
    excerpt: null,
    lede: 'At nine on Saturday morning, a park fills with runners, walkers, dogs and buggies. Nobody is paid and nobody is turned away. Regulars describe the free weekly five-kilometre run as the most reliable social event in their lives, and many say they come for the coffee afterwards as much as the run itself.',
    heading: 'Nine on Saturday',
    tags: ['Running', 'Health', 'Community'],
  },
  {
    key: 'sport-womens-cricket',
    category: 'sport',
    writer: W3,
    title: "Women's cricket is filling grounds. Now for the nets",
    excerpt: 'Record crowds at the top, borrowed kit at the bottom.',
    lede: "The final drew the biggest crowd the ground had seen in a decade. Twenty miles away, a girls' cricket team was practising with borrowed pads and a net that needed patching. Coaches say the professional game's success is real, but the pathway that feeds it still depends on goodwill and fundraising.",
    heading: 'From the final to the nets',
    tags: ['Cricket', "Women's Sport", 'Grassroots'],
  },
  {
    key: 'sport-injury-return',
    category: 'sport',
    writer: W2,
    title: 'Coming back from a knee injury, slowly',
    excerpt: null,
    lede: 'A semi-professional rugby player describes the nine months between tearing a ligament and playing again. The surgery took an hour. The rest was physiotherapy, doubt, small victories and one very bad week when progress stalled. His advice to anyone starting the same journey: write down every improvement, however small.',
    heading: 'Nine months',
    tags: ['Rugby', 'Injury', 'Health'],
  },
  {
    key: 'sport-swimming-pools',
    category: 'sport',
    writer: W1,
    title: 'The public pool problem',
    excerpt: 'Energy bills are closing pools. Clubs are scrambling for lanes.',
    lede: 'Heating a public pool has become so expensive that several councils have closed theirs or cut opening hours. Swimming clubs now compete for a handful of lanes late at night, and lessons for children have waiting lists that stretch for months. Coaches worry about a generation that never learns to swim properly.',
    heading: 'Lanes after dark',
    tags: ['Swimming', 'Public Services', 'Grassroots'],
  },
  {
    key: 'sport-esports-club',
    category: 'sport',
    writer: W2,
    title: 'A school esports club that teaches teamwork',
    excerpt: null,
    lede: 'When a secondary school started an esports club, some teachers expected a room of silent teenagers staring at screens. Instead they found students drawing tactics on whiteboards, reviewing recordings of their matches and arguing about communication. The club now has a waiting list and a code of conduct written by its members.',
    heading: 'Tactics on the whiteboard',
    tags: ['Esports', 'Schools', 'Teamwork'],
  },
  // Technology
  {
    key: 'tech-boring-software',
    category: 'tech',
    writer: W2,
    title: 'In praise of boring software',
    excerpt: 'The tools that last are the ones nobody talks about.',
    lede: 'The most reliable system at a mid-sized logistics firm is a twenty-year-old database with a plain web front end. Nobody brags about it at conferences. But it has survived three rewrites of the systems around it, because it does one job, documents its quirks and never surprises the people who depend on it.',
    heading: 'Doing one job well',
    tags: ['Software Engineering', 'Maintenance', 'Databases'],
  },
  {
    key: 'tech-ai-classifiers',
    category: 'tech',
    writer: W2,
    title: 'Small models, useful suggestions',
    excerpt: null,
    lede: 'Not every machine learning feature needs a giant model. A newsroom that tags thousands of articles a year uses a simple text classifier trained on its own archive. It suggests a section and a few tags, and an editor accepts or changes them. The model is wrong often enough that nobody trusts it blindly, which is exactly the point.',
    heading: 'Suggest, never decide',
    tags: ['Machine Learning', 'Artificial Intelligence', 'Journalism'],
  },
  {
    key: 'tech-password-managers',
    category: 'tech',
    writer: W1,
    title: 'Getting your family to use a password manager',
    excerpt:
      'A practical guide that starts with the one account that matters most.',
    lede: 'Security advice often fails because it asks people to change everything at once. A more effective approach, according to the support volunteers at one library, is to start with a single account, usually email, and make it safe. Once that habit sticks, the rest follow, one login at a time.',
    heading: 'One account at a time',
    tags: ['Security', 'Privacy', 'Passwords'],
  },
  {
    key: 'tech-open-source-maintainers',
    category: 'tech',
    writer: W2,
    title: 'The volunteers holding up the internet',
    excerpt: null,
    lede: 'A library used by millions of applications is maintained by two people in their spare time. One of them recently stepped back after years of answering bug reports late at night. Their story is common in open source, and it raises an uncomfortable question about who pays for the foundations everyone builds on.',
    heading: 'Two maintainers, millions of users',
    tags: ['Open Source', 'Software Engineering', 'Community'],
  },
  {
    key: 'tech-accessible-forms',
    category: 'tech',
    writer: W1,
    title: 'Forms are where websites lose people',
    excerpt: 'Clear labels and honest error messages beat clever design.',
    lede: 'A council website redesign looked modern and tested well in the office. Then real residents tried to apply for a parking permit. Many gave up on the second page, confused by placeholder text that vanished and errors that only appeared in red. Fixing the form took two days and halved the number of phone calls.',
    heading: 'The second page',
    tags: ['Accessibility', 'Web Design', 'Public Services'],
  },
  {
    key: 'tech-right-to-repair',
    category: 'tech',
    writer: W3,
    title: 'The right to repair your own phone',
    excerpt: null,
    lede: 'A cracked screen used to mean a new phone. New rules in several countries now require manufacturers to sell spare parts and publish repair guides. Independent repair shops say the change is real but incomplete, because some parts are still paired to a single device and refuse to work when moved.',
    heading: 'Parts and pairing',
    tags: ['Right to Repair', 'Hardware', 'Sustainability'],
  },
];

/** Drafts so the writer dashboard has something to edit. */
export const SEED_DRAFTS: readonly SeedArticle[] = [
  {
    key: 'draft-night-buses',
    category: 'politics',
    writer: W1,
    title: 'Night buses and the people who depend on them',
    excerpt: null,
    lede: 'Cleaners, nurses and bakers share the same late buses across the city, and many of them have noticed the timetable thinning out.',
    heading: 'After midnight',
    tags: ['Transport', 'Cities'],
  },
  {
    key: 'draft-spice-market',
    category: 'business',
    writer: W3,
    title: 'A spice merchant on three generations of trade',
    excerpt: 'Notes for a profile.',
    lede: 'The shop smells of cardamom before you reach the door, and the owner keeps the ledger his grandfather started.',
    heading: 'The ledger',
    tags: ['Food', 'Small Business'],
  },
  {
    key: 'draft-code-review',
    category: 'tech',
    writer: W2,
    title: 'What a good code review actually looks like',
    excerpt: null,
    lede: 'Most code review advice is about catching bugs. The best reviewers I know spend more time asking questions.',
    heading: 'Questions first',
    tags: ['Software Engineering'],
  },
  {
    key: 'draft-untitled-film',
    category: '',
    writer: W2,
    title: 'Untitled: film festival notes',
    excerpt: null,
    lede: '',
    heading: '',
    tags: [],
  },
];

export type SeedWorkflowStatus =
  'UNDER_REVIEW' | 'CHANGES_REQUESTED' | 'APPROVED' | 'REJECTED';

export interface SeedWorkflowArticle extends SeedArticle {
  status: SeedWorkflowStatus;
  /** Hours since submission (queue order: larger = older = first). */
  submittedHoursAgo: number;
  /** Editor who decided (CHANGES_REQUESTED / APPROVED / REJECTED) or started reviewing. */
  editor?: string;
  /** Required for CHANGES_REQUESTED and REJECTED. */
  feedback?: string;
}

const E1 = 'editor1@sonder.test';
const E2 = 'editor2@sonder.test';

/** Articles in every in-workflow status so each editor and writer screen has data (M3). */
export const SEED_WORKFLOW: readonly SeedWorkflowArticle[] = [
  {
    key: 'wf-review-ferry',
    status: 'UNDER_REVIEW',
    submittedHoursAgo: 52,
    editor: E1,
    category: 'politics',
    writer: W1,
    title: 'The last ferry and the island that relies on it',
    excerpt: 'A timetable cut, a petition and a council meeting that ran late.',
    lede: 'When the council proposed cutting the last evening ferry, islanders filled the village hall within a week. Nurses, students and shift workers explained how one crossing decides whether they can keep their jobs on the mainland.',
    heading: 'One crossing a night',
    tags: ['Transport', 'Local Government'],
  },
  {
    key: 'wf-review-esports',
    status: 'UNDER_REVIEW',
    submittedHoursAgo: 30,
    category: 'sport',
    writer: W2,
    title: 'A school esports team learns to lose well',
    excerpt: null,
    lede: 'The coach of a school esports team says the hardest lesson is not reaction time but what happens after a defeat. Players review every match together, and the rule is that nobody blames a teammate out loud.',
    heading: 'Reviewing the tape',
    tags: ['Esports', 'Schools', 'Coaching'],
  },
  {
    key: 'wf-review-password-managers',
    status: 'UNDER_REVIEW',
    submittedHoursAgo: 6,
    category: 'tech',
    writer: W3,
    title: 'Why your parents still do not use a password manager',
    excerpt: 'It is not about features. It is about trust and habit.',
    lede: 'Security advice has said the same thing for years: use a password manager. Yet many people over sixty still keep a notebook of passwords in a kitchen drawer, and their reasons are more sensible than the advice admits.',
    heading: 'The kitchen drawer',
    tags: ['Security', 'Privacy', 'Accessibility'],
  },
  {
    key: 'wf-changes-coworking',
    status: 'CHANGES_REQUESTED',
    submittedHoursAgo: 75,
    editor: E2,
    feedback:
      'Strong opening. Please add at least one voice from someone who left the co-working space, and check the rent figures in the third paragraph against the source.',
    category: 'business',
    writer: W1,
    title: 'Co-working spaces after the boom',
    excerpt: null,
    lede: 'The co-working space above the old post office has half as many desks as it did three years ago, and the owner says that is the best thing that happened to it. Fewer members stay longer, and the coffee machine finally works.',
    heading: 'Fewer desks, longer stays',
    tags: ['Work', 'Small Business'],
  },
  {
    key: 'wf-approved-choir',
    status: 'APPROVED',
    submittedHoursAgo: 40,
    editor: E1,
    category: 'entertainment',
    writer: W2,
    title: 'The choir for people who were told they could not sing',
    excerpt: 'No auditions, no sheet music, a waiting list of sixty.',
    lede: 'Every Tuesday a community choir meets in a school hall with one rule: nobody is turned away. Many members were told as children to mouth the words. Now they perform twice a year to a packed room.',
    heading: 'No auditions',
    tags: ['Music', 'Community'],
  },
  {
    key: 'wf-rejected-crypto',
    status: 'REJECTED',
    submittedHoursAgo: 96,
    editor: E2,
    feedback:
      'This reads as promotion for a single product rather than reporting, and the claims are not sourced. We will not run it, but a piece on how small shops handle card fees would be welcome.',
    category: 'business',
    writer: W3,
    title: 'The one payment app every shop should switch to',
    excerpt: null,
    lede: 'A new payment app promises to cut card fees for small shops to almost nothing, and its founders say every independent business should switch this year before prices go up.',
    heading: 'Switching now',
    tags: ['Retail', 'Payments'],
  },
];

/** Builds sanitiser-friendly HTML: lede, a subheading and four pool paragraphs. */
export function buildSeedBody(article: SeedArticle, index: number): string {
  if (!article.lede) return '';
  const pool = PARAGRAPH_POOLS[article.category] ?? [];
  const picked = [0, 1, 2, 3].map(
    (offset) => pool[(index + offset) % pool.length],
  );
  if (pool.length === 0 || picked.some((p) => !p)) {
    return `<p>${escapeHtml(article.lede)}</p>`;
  }
  const [first, second, third, fourth] = picked.map(escapeHtml);
  return [
    `<p>${escapeHtml(article.lede)}</p>`,
    `<p>${first}</p>`,
    `<h2>${escapeHtml(article.heading)}</h2>`,
    `<p>${second}</p>`,
    `<blockquote><p>${third}</p></blockquote>`,
    `<p>${fourth}</p>`,
  ].join('\n');
}

function escapeHtml(text: string): string {
  return text
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;');
}
