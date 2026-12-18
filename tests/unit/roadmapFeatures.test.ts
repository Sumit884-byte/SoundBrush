import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { builtInCritique } from '../../src/ai/client';
import { nearestColorId } from '../../src/core/colors';
import { computeGeometryMetrics, describeShapeCompact, describeSpatialRelations } from '../../src/core/describe';
import { makeShape } from '../../src/core/scene';
import { tactileLegendText, tactileSvg } from '../../src/export/svg';
import { findLesson, FUNDAMENTAL_NAMES, FUNDAMENTALS, LESSONS } from '../../src/lessons/library';
import { ProgressStore } from '../../src/storage/progress';
import {
  addFeedback,
  appreciatePost,
  createPost,
  createShareSnapshot,
  deletePost,
  getProfile,
  getShareSnapshot,
  listPosts,
  listProfiles,
  upsertProfile,
} from '../../server/community';

describe('roadmap features', () => {
  it('maps custom hex colours to the nearest accessible audio colour instrument', () => {
    expect(nearestColorId('#ff1100')).toBe('red');
    expect(nearestColorId('#0044ff')).toBe('blue');
    expect(nearestColorId('#000000')).toBe('black');
    expect(nearestColorId('#ffd000')).toBe('yellow');
  });

  it('produces compact <= 40-char Braille descriptions and spatial relationships', () => {
    const house = makeShape({
      type: 'rect',
      points: [
        { x: 300, y: 400 },
        { x: 700, y: 800 },
      ],
      color: 'blue',
      label: 'very long house facade label name',
    });
    const door = makeShape({
      type: 'rect',
      points: [
        { x: 450, y: 600 },
        { x: 550, y: 780 },
      ],
      color: 'red',
      label: 'door',
    });
    const compact = describeShapeCompact(house);
    expect(compact.length).toBeLessThanOrEqual(40);
    expect(describeSpatialRelations(door, [house, door])).toContain('inside');
  });

  it('computes geometry metrics and non-judgmental built-in coaching critique', () => {
    const circle = makeShape({ type: 'circle', points: [{ x: 500, y: 500 }, { x: 650, y: 500 }], color: 'yellow', label: 'sun' });
    const stroke = makeShape({
      type: 'stroke',
      points: [
        { x: 660, y: 500 },
        { x: 780, y: 520 },
      ],
      color: 'red',
    });
    const m = computeGeometryMetrics([circle, stroke]);
    expect(m.shapeCount).toBe(2);
    expect(m.closedCount).toBe(1);
    expect(m.openCount).toBe(1);
    expect(m.unlabeledCount).toBe(1);

    const emptyCoach = builtInCritique([]);
    expect(emptyCoach.source).toBe('built-in');
    expect(emptyCoach.uncertainty.length).toBeGreaterThan(5);

    const coach = builtInCritique([circle, stroke], 'Sunny sketch');
    expect(coach.strengths.length).toBeGreaterThan(0);
    expect(coach.suggestions.length).toBeGreaterThan(0);
    expect(coach.observation).not.toMatch(/\b\d+\s*\/\s*10\b/);
  });

  it('tracks learning progress and recommends adaptive next lessons without numeric grading', () => {
    const mem = new Map<string, string>();
    const store = new ProgressStore({
      getItem: (k) => mem.get(k) ?? null,
      setItem: (k, v) => {
        mem.set(k, v);
      },
    });
    const initial = store.recommendNext(FUNDAMENTAL_NAMES, LESSONS.map((l) => l.title));
    expect(initial.suggestedLesson).toBe(FUNDAMENTAL_NAMES[0]);

    store.record({
      lessonTitle: 'Line & Shape Control',
      category: 'fundamental',
      completedSteps: 2,
      totalSteps: 3,
      completed: false,
      observations: ['open-shape'],
    });
    store.record({
      lessonTitle: 'Sun',
      category: 'subject',
      completedSteps: 1,
      totalSteps: 2,
      completed: false,
      observations: ['open-shape'],
    });
    const afterOpen = store.recommendNext(FUNDAMENTAL_NAMES, LESSONS.map((l) => l.title));
    expect(afterOpen.suggestedLesson).toBe('Closed Shapes & Loops');
    expect(FUNDAMENTALS.length).toBeGreaterThanOrEqual(4);
    expect(findLesson('Closed Shapes & Loops')?.category).toBe('fundamental');
  });

  it('supports US Letter tactile SVG sizing and plain-text Braille companion legend', () => {
    const shape = makeShape({ type: 'circle', points: [{ x: 400, y: 400 }, { x: 520, y: 400 }], color: 'blue', label: 'pond' });
    const letterSvg = tactileSvg([shape], 'Pond', { pageSize: 'letter' });
    expect(letterSvg).toContain('width="195mm"');
    const a4Svg = tactileSvg([shape], 'Pond', { pageSize: 'a4' });
    expect(a4Svg).toContain('width="190mm"');
    const legend = tactileLegendText([shape], 'Pond');
    expect(legend).toContain('Pond — Tactile Legend');
    expect(legend).toContain('pond');
  });
});

describe('community showcase & share server handlers', () => {
  const storePath = path.join(os.tmpdir(), 'soundbrush-community.json');
  let priorData: string | null = null;

  beforeAll(() => {
    if (fs.existsSync(storePath)) priorData = fs.readFileSync(storePath, 'utf8');
  });

  afterAll(() => {
    if (priorData !== null) fs.writeFileSync(storePath, priorData, 'utf8');
    else if (fs.existsSync(storePath)) fs.unlinkSync(storePath);
  });

  it('publishes posts with private author-only appreciation counts, guided feedback, and share snapshots', () => {
    const shape = makeShape({ type: 'circle', points: [{ x: 500, y: 500 }, { x: 600, y: 500 }], color: 'yellow', label: 'moon' });
    const created = createPost({
      title: 'Night Moon',
      authorName: 'Asha',
      space: 'blind',
      altText: 'A yellow circle moon at the centre.',
      shapes: [shape],
      artStyle: 'storybook',
    });
    expect(created.status).toBe(201);
    const body = created.body as { post: { id: string }; authorToken: string };
    expect(body.post.id).toBeTruthy();

    expect(appreciatePost(body.post.id).status).toBe(200);
    const fb = addFeedback(body.post.id, { author: 'Sam', focus: 'composition', note: 'Great centred balance!' });
    expect(fb.status).toBe(201);

    const publicList = listPosts('blind');
    const publicPost = (publicList.body as { posts: { id: string; privateLikes?: number; feedback: unknown[] }[] }).posts.find(
      (p) => p.id === body.post.id,
    );
    expect(publicPost).toBeDefined();
    expect(publicPost?.privateLikes).toBeUndefined();
    expect(publicPost?.feedback.length).toBe(1);

    const authorList = listPosts('blind', body.authorToken);
    const authorPost = (authorList.body as { posts: { id: string; privateLikes?: number }[] }).posts.find((p) => p.id === body.post.id);
    expect(authorPost?.privateLikes).toBe(1);

    const snapRes = createShareSnapshot({ title: 'Moon Share', altText: 'A moon', shapes: [shape], artStyle: 'plain' });
    expect(snapRes.status).toBe(201);
    const snapId = (snapRes.body as { id: string }).id;
    const loaded = getShareSnapshot(snapId);
    expect(loaded.status).toBe(200);
    expect((loaded.body as { share: { title: string } }).share.title).toBe('Moon Share');
  });

  it('supports artist profiles listing all published drawings and owner-only unpublishing', () => {
    const circle = makeShape({ type: 'circle', points: [{ x: 400, y: 400 }, { x: 480, y: 400 }], color: 'blue', label: 'wave' });
    const profRes = upsertProfile({
      displayName: 'Maya Lin',
      handle: 'maya-draws',
      bio: 'Tactile ocean sketches.',
    });
    expect(profRes.status).toBe(201);
    const { ownerToken } = profRes.body as { ownerToken: string };

    // Impersonating / overwriting a claimed handle without the owner token is rejected.
    expect(upsertProfile({ displayName: 'Fake', handle: 'maya-draws', bio: 'nope' }).status).toBe(409);

    const p1 = createPost({
      title: 'Morning Tide',
      authorName: 'Maya Lin',
      authorHandle: 'maya-draws',
      profileToken: ownerToken,
      space: 'all',
      altText: 'A blue wave circle.',
      shapes: [circle],
      artStyle: 'plain',
    });
    const p2 = createPost({
      title: 'Evening Tide',
      authorName: 'Maya Lin',
      authorHandle: 'maya-draws',
      profileToken: ownerToken,
      space: 'blind',
      altText: 'Second wave.',
      shapes: [circle],
      artStyle: 'watercolour',
    });
    expect(p1.status).toBe(201);
    expect(p2.status).toBe(201);

    const p1Id = (p1.body as { post: { id: string } }).post.id;
    expect(appreciatePost(p1Id).status).toBe(200);

    // Public viewer sees all published drawings on Maya's profile without private like counts.
    const pubProf = getProfile('maya-draws');
    expect(pubProf.status).toBe(200);
    const pubBody = pubProf.body as {
      profile: { handle: string; displayName: string; bio: string; drawingCount: number };
      posts: { id: string; privateLikes?: number; isOwner?: boolean }[];
    };
    expect(pubBody.profile.displayName).toBe('Maya Lin');
    expect(pubBody.profile.drawingCount).toBe(2);
    expect(pubBody.posts.length).toBe(2);
    expect(pubBody.posts.every((p) => p.privateLikes === undefined)).toBe(true);

    // Owner sees private likes and isOwner flag via profile token.
    const ownerProf = getProfile('maya-draws', ownerToken);
    const ownerBody = ownerProf.body as { posts: { id: string; privateLikes?: number; isOwner?: boolean }[] };
    const tide = ownerBody.posts.find((p) => p.id === p1Id);
    expect(tide?.privateLikes).toBe(1);
    expect(tide?.isOwner).toBe(true);

    // Directory includes Maya with drawingCount 2.
    const dir = listProfiles();
    const entry = (dir.body as { profiles: { handle: string; drawingCount: number }[] }).profiles.find((pr) => pr.handle === 'maya-draws');
    expect(entry?.drawingCount).toBe(2);

    // Non-owner cannot unpublish; owner can.
    expect(deletePost(p1Id).status).toBe(403);
    expect(deletePost(p1Id, ownerToken).status).toBe(200);
    const afterDel = getProfile('maya-draws');
    expect((afterDel.body as { profile: { drawingCount: number } }).profile.drawingCount).toBe(1);
  });
});
