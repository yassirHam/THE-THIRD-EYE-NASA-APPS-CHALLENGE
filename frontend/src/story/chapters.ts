import type { FieldView, SeamView } from '../lib/field'
import type { WhyCard } from './WhyPopover'

export type Art =
  | { kind: 'third' }
  | {
      kind: 'field'
      view: FieldView
      clouds?: boolean
      /** parallel universe: chunks under cloud are counted as seen with no fire */
      cloudsAsZero?: boolean
      toggles?: boolean
    }
  | { kind: 'seam'; view: SeamView; headline?: string }
  | { kind: 'verdict' }

export interface Choice {
  label: string
  /** Node id in this chapter, a chapter id prefixed with '#', or a route starting with '/'. */
  to: string
  /** marks the answer that keeps the reader in the main universe */
  correct?: boolean
  /** returns from a parallel universe to the question node named in `to` */
  back?: boolean
}

export interface StoryNode {
  id: string
  text: string[]
  /** When set, the node asks the reader something and the choices are their possible answers. */
  question?: string
  /** Optional "Wanna know why?" visual popovers addressing natural follow-up doubts */
  whyCards?: WhyCard[]
  /** 'parallel' nodes show where a wrong answer leads, then send the reader back */
  universe?: 'parallel'
  /** where "Skip step" goes; defaults to the correct answer, then the first choice */
  skip?: string
  art?: Art
  choices: Choice[]
}

export interface Chapter {
  id: string
  title: string
  hint: string
  caption: string
  art: Art
  nodes: StoryNode[]
}

/** Where "Skip step" leads from a node: never into a parallel universe. */
export function skipTarget(node: StoryNode) {
  return node.skip ?? (node.choices.find((c) => c.correct) ?? node.choices[0]).to
}

/** Story Mode script. Every illustration in this mode is constructed or labelled; chapters say so
 *  on screen. Wording follows docs/internal/THE_THIRD_EYE_FRONTEND_CONTRACT.md: the third eye reviews comparisons,
 *  it does not see hidden fire or a third sensor. */
export const CHAPTERS: Chapter[] = [
  {
    id: 'third-eye',
    title: 'Open the third eye',
    hint: 'Why two satellites disagree.',
    caption: 'Reviews both records. Sees no extra fire.',
    art: { kind: 'third' },
    nodes: [
      {
        id: 'start',
        text: [
          "Hello, I'm Professor Orez. Two NASA satellites watch the same Earth—yet they tell different fire stories.",
          'Each satellite splits the ground into tiny map squares (tiles). The third eye checks whether a fire trend is real—or just a camera switch.',
        ],
        whyCards: [
          {
            id: 'why-disagree',
            prompt: 'Wanna know why two satellites disagree?',
            objectLabel: 'Two Satellite Lenses',
            visual: 'dual-lens',
            title: 'Different cameras, different counts',
            explanation: 'The older satellite shoots wide 1 km tiles and misses small sparks. The newer one zooms in sharper and spots them—even when the fire never changed.',
          },
        ],
        choices: [
          { label: 'Show me the two eyes.', to: '#two-eyes' },
          { label: 'What does the third eye check?', to: 'checks' },
        ],
      },
      {
        id: 'checks',
        text: [
          'Three simple checks: could switching satellites flip the trend? Were enough clear days seen? And was the fix tested here?',
          'If any check fails, you get an honest reason instead of a fake chart.',
        ],
        choices: [{ label: 'Show me the two eyes.', to: '#two-eyes' }],
      },
    ],
  },
  {
    id: 'two-eyes',
    title: 'Compare the two eyes',
    hint: 'Look through MODIS, then VIIRS.',
    caption: 'Same land, same day, different tiles.',
    art: { kind: 'field', view: 'ground', toggles: true },
    nodes: [
      {
        id: 'start',
        art: { kind: 'field', view: 'ground', toggles: true },
        text: ['Here is real land in eastern Angola from orbit. Each glowing dot is a sample fire we placed to test both cameras.'],
        choices: [{ label: 'Look through the older eye (MODIS).', to: 'modis' }],
      },
      {
        id: 'modis',
        art: { kind: 'field', view: 'modis', toggles: true },
        text: [
          'MODIS (since 2002) uses large 1 km squares. A small fire can be too faint inside a huge square to set off an alarm.',
        ],
        whyCards: [
          {
            id: 'why-big-tile',
            prompt: 'Wanna know why big squares miss small fires?',
            objectLabel: '1 km Satellite Tile',
            visual: 'big-tile',
            title: 'Cool forest drowns out a tiny flame',
            explanation: 'A small fire heats only a tiny corner of a 1 km box. Averaged across the whole square, the pixel still looks cool—so the sensor skips it.',
          },
        ],
        choices: [{ label: 'Look through the newer eye (VIIRS).', to: 'viirs' }],
      },
      {
        id: 'viirs',
        art: { kind: 'field', view: 'viirs', toggles: true },
        text: [
          'VIIRS (from 2012) uses smaller, sharper squares and catches smaller fires.',
          'Exact same land, exact same day—yet more squares light up.',
        ],
        question: 'So which eye is right?',
        skip: 'both',
        choices: [
          { label: 'The older eye, MODIS.', to: 'u-modis' },
          { label: 'The newer eye, VIIRS.', to: 'u-viirs' },
          { label: 'Neither, on its own.', to: 'both', correct: true },
        ],
      },
      {
        id: 'u-modis',
        universe: 'parallel',
        art: { kind: 'field', view: 'modis' },
        text: [
          'In this universe, only the older eye is trusted.',
          'Small fires stay invisible, so every season looks calmer than the ground really was.',
        ],
        whyCards: [
          {
            id: 'why-modis-miss',
            prompt: 'Wanna know why it misses small fires?',
            objectLabel: '1 km Satellite Tile',
            visual: 'big-tile',
            title: 'Coarse pixels hide small burns',
            explanation: 'Because each tile covers a full square kilometre, low-intensity fires blend into the cooler trees around them.',
          },
        ],
        skip: 'both',
        choices: [{ label: 'Go back and answer again.', to: 'viirs', back: true }],
      },
      {
        id: 'u-viirs',
        universe: 'parallel',
        art: { kind: 'seam', view: 'stitched' },
        text: [
          'In this universe, only the newer eye is trusted—starting in 2012.',
          'Glue it onto earlier MODIS years and the line jumps at the switch. In this sample chart, fire looks like it doubled overnight.',
        ],
        whyCards: [
          {
            id: 'why-not-double',
            prompt: "Wanna know why fire didn't actually double?",
            objectLabel: '2012 Satellite Switch',
            visual: 'double-handover',
            title: 'The camera upgraded—not the fire',
            explanation: 'The newer satellite simply started detecting smaller fires that were already there. The chart jumped because the ruler changed. In other places the same switch pushes the line down instead.',
          },
        ],
        skip: 'both',
        choices: [{ label: 'Go back and answer again.', to: 'viirs', back: true }],
      },
      {
        id: 'both',
        art: { kind: 'field', view: 'both', toggles: true },
        text: [
          'Neither eye is wrong—they just measure with different rulers.',
          'That is why you cannot simply glue the two records end to end.',
        ],
        whyCards: [
          {
            id: 'why-rulers',
            prompt: 'Wanna know why neither eye is wrong?',
            objectLabel: 'Two Different Rulers',
            visual: 'grid-rulers',
            title: 'Inches vs. feet on the same table',
            explanation: 'Both sensors report honestly. Counting in smaller tiles gives a bigger number than bigger tiles—just like measuring the same table in inches instead of feet.',
          },
        ],
        choices: [{ label: 'What about cloudy days?', to: '#clouds' }],
      },
    ],
  },
  {
    id: 'clouds',
    title: 'Count only what was seen',
    hint: 'Hidden ground is not zero fire.',
    caption: 'Hazy tiles were never seen.',
    art: { kind: 'field', view: 'modis', clouds: true },
    nodes: [
      {
        id: 'start',
        text: ['Clouds roll in. Underneath them, neither satellite can see fire—or know that the land is safe.'],
        question: 'How should cloudy tiles count?',
        whyCards: [
          {
            id: 'why-clouds-not-zero-q',
            prompt: "Wanna know why a cloudy day isn't always zero?",
            objectLabel: 'Clouds & Clear Gaps',
            visual: 'cloud-gaps',
            title: 'Satellites peek through gaps in the clouds',
            explanation: "Clouds rarely seal off an entire region all day. Satellites still catch fires through clear breaks—and only mark 'Unseen' when the whole sky is blocked.",
          },
        ],
        skip: 'right',
        choices: [
          { label: 'Count cloudy tiles as no fire (0).', to: 'u-zero' },
          { label: 'Leave cloudy tiles out of the count.', to: 'right', correct: true },
        ],
      },
      {
        id: 'u-zero',
        universe: 'parallel',
        art: { kind: 'field', view: 'modis', clouds: true, cloudsAsZero: true },
        text: [
          'In this universe, every hidden cloudy square counts as "no fire."',
          'The rate drops artificially—making cloudy or smoky weeks look safer than sunny ones.',
        ],
        whyCards: [
          {
            id: 'why-cloud-hides-fire',
            prompt: 'Wanna know why counting clouds as zero tricks us?',
            objectLabel: 'Hidden Fire Under Cloud',
            visual: 'cloud-hidden',
            title: 'A cloud blocks the camera, not the fire',
            explanation: 'Fires can still burn right beneath thick smoke or clouds. Stamping unseen land as "0" hides real fires and fakes a drop.',
          },
        ],
        skip: 'right',
        choices: [{ label: 'Go back and answer again.', to: 'start', back: true }],
      },
      {
        id: 'right',
        text: ['Exactly right. We only count tiles the satellite could actually see clearly.'],
        whyCards: [
          {
            id: 'why-clouds-not-zero-r',
            prompt: "Wanna know why it's not always zero on a cloudy day?",
            objectLabel: 'Clouds & Clear Gaps',
            visual: 'cloud-gaps',
            title: 'Clear gaps still show fires—total cover reads Unseen',
            explanation: 'Even on a cloudy day, moving gaps let satellites spot active fires underneath. And if clouds block 100% of a month, the chart says "Unavailable"—never zero.',
          },
        ],
        choices: [{ label: 'So what number goes on the calendar?', to: 'rate' }],
      },
      {
        id: 'rate',
        text: [
          'We report fire tiles per 1,000 clearly seen land tiles.',
          'If clouds block every single day, the month reads "Unavailable"—never zero.',
        ],
        whyCards: [
          {
            id: 'why-per-1000',
            prompt: 'Wanna know why we divide by clear tiles?',
            objectLabel: 'Clear-Tile Ratio',
            visual: 'cloud-fraction',
            title: 'Fair comparison across cloudy & sunny months',
            explanation: 'Dividing only by the tiles the camera actually saw keeps a cloudy month on the exact same scale as a sunny month.',
          },
        ],
        choices: [{ label: 'Show me where the satellites switch.', to: '#seam' }],
      },
    ],
  },
  {
    id: 'seam',
    title: 'Find the seam',
    hint: 'Where one satellite hands off to the next.',
    caption: 'Sample chart, real problem.',
    art: { kind: 'seam', view: 'stitched' },
    nodes: [
      {
        id: 'start',
        art: { kind: 'seam', view: 'stitched' },
        text: ['Glue both satellites into one line and look at 2012: in this sample chart, fire appears to nearly double overnight.'],
        question: 'Did fire really double in 2012?',
        whyCards: [
          {
            id: 'why-2012-clue',
            prompt: 'Wanna know what happened in 2012?',
            objectLabel: '2012 Seam Jump',
            visual: 'seam-jump',
            title: 'A sharper satellite switched on in 2012',
            explanation: '2012 is the exact year the finer VIIRS satellite started recording. Look closely before trusting a sudden step right at a handover year.',
          },
        ],
        skip: 'eyes',
        choices: [
          { label: 'Yes, the line says so.', to: 'u-double' },
          { label: 'Not sure—the satellite changed that year.', to: 'eyes', correct: true },
        ],
      },
      {
        id: 'u-double',
        universe: 'parallel',
        art: { kind: 'seam', view: 'stitched', headline: 'Fire doubles across the region' },
        text: [
          'In this universe, headlines announce that fire doubled in 2012.',
          'Budgets and reports react to a jump that came from changing cameras—not from the forest.',
        ],
        whyCards: [
          {
            id: 'why-real-vs-seam',
            prompt: 'Wanna know how a real fire surge looks different?',
            objectLabel: 'Real Surge vs. Camera Switch',
            visual: 'real-vs-seam',
            title: 'A real surge moves both satellites together',
            explanation: 'When burning truly doubles, the older satellite climbs too. If only the newer satellite steps up (or down) right at the switch year, you are looking at a seam.',
          },
        ],
        skip: 'eyes',
        choices: [{ label: 'Go back and answer again.', to: 'start', back: true }],
      },
      {
        id: 'eyes',
        art: { kind: 'seam', view: 'both-eyes' },
        text: [
          'Spot on. Draw each satellite separately: the older satellite kept watching after 2012 and saw no doubling.',
          'The jump came from switching eyes, not from the ground.',
        ],
        whyCards: [
          {
            id: 'why-2012-jump',
            prompt: 'Wanna know why the old satellite stayed flat?',
            objectLabel: '2012 Seam Jump',
            visual: 'seam-jump',
            title: 'Same camera = honest before-and-after check',
            explanation: 'Because the older MODIS eye kept flying alongside VIIRS for years, we can check it directly—and confirm fire never suddenly doubled.',
          },
        ],
        choices: [{ label: 'Can we fix the jump?', to: 'fix' }],
      },
      {
        id: 'fix',
        art: { kind: 'seam', view: 'corrected' },
        text: [
          'We can adjust the newer satellite to match the older scale using years when both were flying together.',
          'In a clean sample it lines right up—but real weather and seasons are messier.',
        ],
        choices: [{ label: 'How do you know the fix works?', to: 'test' }],
      },
      {
        id: 'test',
        art: { kind: 'seam', view: 'corrected' },
        text: [
          'We stress-test it first. Before trusting any switch, we stage a fake handover during overlap years and check if our fix still matches the real same-satellite trend.',
          'If the fix fails, The Third Eye warns you instead of guessing.',
        ],
        whyCards: [
          {
            id: 'why-overlap-test',
            prompt: 'Wanna know how the fake-switch test works?',
            objectLabel: 'Overlap Bridge Test',
            visual: 'overlap-bridge',
            title: 'Test the adjustment where you already know the answer',
            explanation: 'During overlap years, both satellites watched the exact same fires. We hide the old eye, apply our fix to the new one, and score how close it gets.',
          },
        ],
        choices: [{ label: 'So what answer do I get?', to: '#verdict' }],
      },
    ],
  },
  {
    id: 'verdict',
    title: 'Read the verdict',
    hint: 'Five honest answers.',
    caption: 'None of them claims perfection.',
    art: { kind: 'verdict' },
    nodes: [
      {
        id: 'start',
        text: [
          'Whenever you compare two fire seasons, The Third Eye returns one of five honest verdicts.',
          'Even the strongest verdict means tested fixes agree—never that satellites saw every spark.',
        ],
        whyCards: [
          {
            id: 'why-honest-unknown',
            prompt: "Wanna know why we sometimes say 'Cannot tell'?",
            objectLabel: 'Honest Uncertainty Scale',
            visual: 'verdict-scale',
            title: 'Refusing to guess prevents wrong headlines',
            explanation: 'When two reasonable fixes point in opposite directions—or too many days were missing—holding back the verdict is the only honest answer.',
          },
        ],
        choices: [
          { label: 'What happens when a satellite retires?', to: 'closing' },
          { label: 'Try a real Fire Case now.', to: '/mission?view=case&from=story' },
        ],
      },
      {
        id: 'closing',
        text: [
          'Suomi NPP stopped sending new data on 2 November 2026.',
          'Newer satellites (NOAA-20 and NOAA-21) earn trust one by one—only after passing their own overlap check.',
        ],
        whyCards: [
          {
            id: 'why-new-sat',
            prompt: 'Wanna know why a new satellite needs its own test?',
            objectLabel: 'Satellite Orbit Handoff',
            visual: 'new-satellite',
            title: 'Every spacecraft sees Earth slightly differently',
            explanation: 'Different overpass times, angles, and sensor calibration can shift fire counts. Testing each new satellite prevents a brand-new seam.',
          },
        ],
        choices: [
          { label: 'Try a real Fire Case.', to: '/mission?view=case&from=story' },
          { label: 'Explore Maps & Research Lab.', to: '/lab?from=story' },
          { label: 'Try the Blind Pilot challenge.', to: '/pilot' },
        ],
      },
    ],
  },
]

export const VERDICTS: { label: string; meaning: string; tone: 'ok' | 'warn' | 'gap' | 'out' | 'fail' }[] = [
  { label: 'Consistent across tested corrections', meaning: 'Every tested fix gives the same answer.', tone: 'ok' },
  { label: 'Depends on the correction', meaning: 'Tested fixes disagree. You see both.', tone: 'warn' },
  { label: 'Not enough usable evidence', meaning: 'Too few clear days, or a check is missing.', tone: 'gap' },
  { label: 'Outside evaluated calibration', meaning: 'Raw data shown; fix was not tested here yet.', tone: 'out' },
  { label: 'Calibration check failed', meaning: 'The fix was tested here and failed.', tone: 'fail' },
]

export function chapterIndex(id: string) {
  return CHAPTERS.findIndex((c) => c.id === id)
}
