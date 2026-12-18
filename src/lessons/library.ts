import type { Lesson } from './types.ts';

/**
 * Built-in lessons: each object broken into a few simple parts, big enough to
 * trace by sound. Coordinates are on the 1000×1000 canvas (y grows downwards).
 */
export const LESSONS: Lesson[] = [
  {
    title: 'Sun',
    steps: [
      { label: 'sun', color: 'yellow', instruction: 'Draw a big circle in the centre. This is the sun.', guide: { type: 'circle', cx: 500, cy: 500, r: 200 } },
      { label: 'ray up', color: 'yellow', instruction: 'Draw a short line straight up from the top of the circle.', guide: { type: 'line', points: [[500, 270], [500, 120]] } },
      { label: 'ray down', color: 'yellow', instruction: 'Now a short line straight down from the bottom.', guide: { type: 'line', points: [[500, 730], [500, 880]] } },
      { label: 'ray left', color: 'yellow', instruction: 'A short line to the left, from the left side of the circle.', guide: { type: 'line', points: [[270, 500], [120, 500]] } },
      { label: 'ray right', color: 'yellow', instruction: 'And one to the right.', guide: { type: 'line', points: [[730, 500], [880, 500]] } },
    ],
  },
  {
    title: 'House',
    steps: [
      { label: 'walls', color: 'red', instruction: 'Draw a big square in the bottom half: the walls.', guide: { type: 'rect', x: 250, y: 450, w: 500, h: 420 } },
      { label: 'roof', color: 'black', instruction: 'Draw the roof: start at the top left corner of the walls, go up to the middle, then down to the top right corner.', guide: { type: 'polyline', points: [[250, 450], [500, 200], [750, 450]] } },
      { label: 'door', color: 'blue', instruction: 'Draw a tall, narrow rectangle at the bottom middle: the door.', guide: { type: 'rect', x: 440, y: 680, w: 120, h: 190 } },
      { label: 'window', color: 'blue', instruction: 'Draw a small square on the left side of the wall: a window.', guide: { type: 'rect', x: 310, y: 520, w: 110, h: 110 } },
    ],
  },
  {
    title: 'Tree',
    steps: [
      { label: 'trunk', color: 'black', instruction: 'Draw a straight line from the bottom centre up to the middle: the trunk.', guide: { type: 'line', points: [[500, 900], [500, 520]] } },
      { label: 'leaves', color: 'green', instruction: 'Draw a big circle sitting on top of the trunk: the leaves.', guide: { type: 'circle', cx: 500, cy: 340, r: 220 } },
      { label: 'ground', color: 'green', instruction: 'Draw a long line across the bottom: the ground.', guide: { type: 'line', points: [[100, 900], [900, 900]] } },
    ],
  },
  {
    title: 'Cat',
    steps: [
      { label: 'body', color: 'black', instruction: 'Draw a big circle in the bottom half: the body.', guide: { type: 'circle', cx: 500, cy: 650, r: 220 } },
      { label: 'head', color: 'black', instruction: 'Draw a smaller circle on top of the body: the head.', guide: { type: 'circle', cx: 500, cy: 300, r: 130 } },
      { label: 'left ear', color: 'black', instruction: 'Draw a small pointed tent on the top left of the head: up, then down.', guide: { type: 'polyline', points: [[400, 230], [410, 120], [470, 180]] } },
      { label: 'right ear', color: 'black', instruction: 'Now the same on the top right of the head.', guide: { type: 'polyline', points: [[530, 180], [590, 120], [600, 230]] } },
      { label: 'tail', color: 'black', instruction: 'Draw a curvy line from the right side of the body up and out: the tail.', guide: { type: 'polyline', points: [[715, 700], [820, 650], [860, 540], [830, 450]] } },
    ],
  },
  {
    title: 'Face',
    steps: [
      { label: 'face', color: 'black', instruction: 'Draw a big circle in the centre: the face.', guide: { type: 'circle', cx: 500, cy: 500, r: 330 } },
      { label: 'left eye', color: 'blue', instruction: 'Draw a small circle up and to the left inside the face: the left eye.', guide: { type: 'circle', cx: 380, cy: 420, r: 45 } },
      { label: 'right eye', color: 'blue', instruction: 'Now a small circle up and to the right: the right eye.', guide: { type: 'circle', cx: 620, cy: 420, r: 45 } },
      { label: 'smile', color: 'red', instruction: 'Draw a smile: a curve from lower left, dipping down, then up to lower right.', guide: { type: 'polyline', points: [[360, 600], [430, 670], [500, 690], [570, 670], [640, 600]] } },
    ],
  },
  {
    title: 'Flower',
    steps: [
      { label: 'stem', color: 'green', instruction: 'Draw a straight line from the bottom centre up to the middle: the stem.', guide: { type: 'line', points: [[500, 920], [500, 480]] } },
      { label: 'centre', color: 'yellow', instruction: 'Draw a small circle at the top of the stem: the centre of the flower.', guide: { type: 'circle', cx: 500, cy: 400, r: 70 } },
      { label: 'top petal', color: 'red', instruction: 'Draw a circle just above the centre: a petal.', guide: { type: 'circle', cx: 500, cy: 250, r: 80 } },
      { label: 'left petal', color: 'red', instruction: 'Another petal on the left of the centre.', guide: { type: 'circle', cx: 350, cy: 400, r: 80 } },
      { label: 'right petal', color: 'red', instruction: 'And one on the right.', guide: { type: 'circle', cx: 650, cy: 400, r: 80 } },
      { label: 'leaf', color: 'green', instruction: 'Draw a short slanted line from the stem out to the right: a leaf.', guide: { type: 'line', points: [[500, 720], [640, 620]] } },
    ],
  },
  {
    title: 'Fish',
    steps: [
      { label: 'body', color: 'blue', instruction: 'Draw a big circle a little left of centre: the body.', guide: { type: 'circle', cx: 430, cy: 500, r: 220 } },
      { label: 'tail', color: 'blue', instruction: 'Draw a sideways triangle on the right of the body: from the body, up and right, straight down, then back to the body.', guide: { type: 'polyline', points: [[650, 500], [850, 350], [850, 650], [650, 500]] } },
      { label: 'eye', color: 'black', instruction: 'Draw a tiny circle on the left side of the body: the eye.', guide: { type: 'circle', cx: 330, cy: 450, r: 30 } },
    ],
  },
  {
    title: 'Star',
    steps: [
      {
        label: 'star',
        color: 'yellow',
        instruction: 'Draw a star in one line: start at the bottom left, go up to the top middle, down to bottom right, up to the left side, across to the right side, and back to the bottom left.',
        guide: { type: 'polyline', points: [[300, 850], [500, 150], [700, 850], [180, 420], [820, 420], [300, 850]] },
      },
    ],
  },
  {
    title: 'Heart',
    steps: [
      { label: 'left side', color: 'red', instruction: 'Start at the bottom centre and curve up the left side, over the top, and back to the middle.', guide: { type: 'polyline', points: [[500, 850], [300, 650], [200, 450], [250, 300], [380, 260], [500, 380]] } },
      { label: 'right side', color: 'red', instruction: 'Now from the middle, curve over the right side and back down to the bottom centre.', guide: { type: 'polyline', points: [[500, 380], [620, 260], [750, 300], [800, 450], [700, 650], [500, 850]] } },
    ],
  },
  {
    title: 'Boat',
    steps: [
      { label: 'hull', color: 'red', instruction: 'Draw the boat: a wide line along the bottom, slanting up at both ends.', guide: { type: 'polyline', points: [[150, 650], [300, 800], [700, 800], [850, 650], [150, 650]] } },
      { label: 'mast', color: 'black', instruction: 'Draw a straight line up from the middle of the boat: the mast.', guide: { type: 'line', points: [[500, 650], [500, 180]] } },
      { label: 'sail', color: 'blue', instruction: 'Draw the sail: from the top of the mast, down and right, then back left to the mast.', guide: { type: 'polyline', points: [[510, 200], [780, 600], [510, 600]] } },
      { label: 'water', color: 'blue', instruction: 'Draw a long wavy line across the bottom: the water.', guide: { type: 'polyline', points: [[60, 880], [200, 850], [350, 880], [500, 850], [650, 880], [800, 850], [940, 880]] } },
    ],
  },
  {
    title: 'Car',
    steps: [
      { label: 'body', color: 'red', instruction: 'Draw a long, flat rectangle across the middle: the car body.', guide: { type: 'rect', x: 150, y: 450, w: 700, h: 200 } },
      { label: 'roof', color: 'red', instruction: 'Draw the roof on top: up from the left, across, and down on the right.', guide: { type: 'polyline', points: [[300, 450], [380, 300], [620, 300], [700, 450]] } },
      { label: 'back wheel', color: 'black', instruction: 'Draw a circle under the left end: a wheel.', guide: { type: 'circle', cx: 310, cy: 660, r: 80 } },
      { label: 'front wheel', color: 'black', instruction: 'Draw another circle under the right end.', guide: { type: 'circle', cx: 690, cy: 660, r: 80 } },
    ],
  },
  {
    title: 'Snowman',
    steps: [
      { label: 'bottom', color: 'blue', instruction: 'Draw a big circle at the bottom.', guide: { type: 'circle', cx: 500, cy: 720, r: 190 } },
      { label: 'middle', color: 'blue', instruction: 'Draw a medium circle sitting on top of it.', guide: { type: 'circle', cx: 500, cy: 400, r: 130 } },
      { label: 'head', color: 'blue', instruction: 'Draw a small circle on top: the head.', guide: { type: 'circle', cx: 500, cy: 180, r: 90 } },
      { label: 'nose', color: 'red', instruction: 'Draw a short line pointing right from the middle of the head: a carrot nose.', guide: { type: 'line', points: [[510, 190], [620, 210]] } },
    ],
  },
];

/**
 * Foundational drawing drills (lines, closures, connections, proportion, overlap)
 * kept distinct from subject lessons so Pictionary guessing stays unambiguous.
 */
export const FUNDAMENTALS: Lesson[] = [
  {
    title: 'Line & Shape Control',
    category: 'fundamental',
    steps: [
      {
        label: 'horizon line',
        color: 'black',
        recommendedTool: 'pen',
        conceptTip: 'Anchor your hand and move in one steady sweep from left to right.',
        instruction: 'Draw a steady horizontal line across the middle from left to right.',
        guide: { type: 'line', points: [[150, 500], [850, 500]] },
      },
      {
        label: 'upright post',
        color: 'blue',
        recommendedTool: 'pen',
        conceptTip: 'Keep vertical strokes even from top to bottom.',
        instruction: 'Draw a straight vertical line down the centre, crossing the first line.',
        guide: { type: 'line', points: [[500, 180], [500, 820]] },
      },
    ],
  },
  {
    title: 'Closed Shapes & Loops',
    category: 'fundamental',
    steps: [
      {
        label: 'closed loop',
        color: 'blue',
        recommendedTool: 'circle',
        conceptTip: 'Meet back where you started so the shape can hold fill colour.',
        instruction: 'Draw a medium circle in the centre and close the loop cleanly.',
        guide: { type: 'circle', cx: 500, cy: 500, r: 210 },
      },
      {
        label: 'frame box',
        color: 'red',
        recommendedTool: 'rect',
        conceptTip: 'Even corners make rectangles distinct from curves.',
        instruction: 'Draw a neat square inside the middle area.',
        guide: { type: 'rect', x: 340, y: 340, w: 320, h: 320 },
      },
    ],
  },
  {
    title: 'Connecting Parts',
    category: 'fundamental',
    steps: [
      {
        label: 'base box',
        color: 'black',
        recommendedTool: 'rect',
        conceptTip: 'Build the main support shape before attaching smaller parts.',
        instruction: 'Draw a sturdy rectangle in the lower centre.',
        guide: { type: 'rect', x: 300, y: 500, w: 400, h: 280 },
      },
      {
        label: 'joined arch',
        color: 'red',
        recommendedTool: 'pen',
        conceptTip: 'Touch both top corners closely so there is no unintended gap.',
        instruction: 'Start at the top left corner of the box, rise to a peak above it, and meet the top right corner.',
        guide: { type: 'polyline', points: [[300, 500], [500, 250], [700, 500]] },
      },
    ],
  },
  {
    title: 'Proportions: Big to Small',
    category: 'fundamental',
    steps: [
      {
        label: 'large anchor',
        color: 'green',
        recommendedTool: 'circle',
        conceptTip: 'Establishing the largest shape first sets scale for everything else.',
        instruction: 'Draw a large circle filling the lower middle.',
        guide: { type: 'circle', cx: 450, cy: 580, r: 250 },
      },
      {
        label: 'medium partner',
        color: 'yellow',
        recommendedTool: 'circle',
        conceptTip: 'Compare the second shape against the anchor so its relative size feels clear.',
        instruction: 'Draw a smaller circle resting near the upper right edge of the large circle.',
        guide: { type: 'circle', cx: 740, cy: 320, r: 110 },
      },
    ],
  },
  {
    title: 'Overlap & Depth',
    category: 'fundamental',
    steps: [
      {
        label: 'distant hill',
        color: 'blue',
        recommendedTool: 'circle',
        conceptTip: 'Background elements sit behind foreground shapes.',
        instruction: 'Draw a large circle slightly left of centre.',
        guide: { type: 'circle', cx: 420, cy: 480, r: 230 },
      },
      {
        label: 'front frame',
        color: 'black',
        recommendedTool: 'rect',
        conceptTip: 'Overlapping shapes create clear foreground and background order.',
        instruction: 'Draw a rectangle overlapping the right side of the circle.',
        guide: { type: 'rect', x: 460, y: 420, w: 320, h: 320 },
      },
    ],
  },
];

export const ALL_LESSONS: Lesson[] = [...FUNDAMENTALS, ...LESSONS];

/** Find a built-in lesson by name, forgiving case, plurals and articles ("a cat", "cats"). */
export function findLesson(subject: string): Lesson | undefined {
  const s = subject
    .toLowerCase()
    .replace(/^(an?|the|my)\s+/, '')
    .replace(/[^a-z &:]/g, '')
    .trim();
  return ALL_LESSONS.find((l) => {
    const t = l.title.toLowerCase();
    return s === t || s === `${t}s` || s === `${t}es` || l.title.toLowerCase().replace(/[^a-z ]/g, '') === s;
  });
}

export const FUNDAMENTAL_NAMES = FUNDAMENTALS.map((l) => l.title);
export const LESSON_NAMES = ALL_LESSONS.map((l) => l.title);
