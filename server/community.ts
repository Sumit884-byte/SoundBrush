import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import type { ArtStyle } from '../src/core/artStyles.ts';
import type { Shape } from '../src/core/types.ts';
import type { HandlerResult } from './describe.ts';

export type CommunitySpace = 'blind' | 'beginners' | 'all';

export interface GuidedFeedback {
  id: string;
  author: string;
  note: string;
  focus: 'composition' | 'shapes' | 'encouragement';
  createdAt: string;
}

export interface ArtistProfile {
  handle: string;
  displayName: string;
  bio: string;
  createdAt: string;
  updatedAt: string;
  ownerTokenHash: string;
}

export interface CommunityPost {
  id: string;
  title: string;
  altText: string;
  space: CommunitySpace;
  authorName: string;
  authorHandle: string;
  shapes: Shape[];
  artStyle: ArtStyle;
  createdAt: string;
  feedback: GuidedFeedback[];
  likes: number;
  authorTokenHash: string;
  reports: number;
}

export interface ShareSnapshot {
  id: string;
  title: string;
  altText: string;
  shapes: Shape[];
  artStyle: ArtStyle;
  createdAt: string;
}

interface StoreState {
  posts: CommunityPost[];
  shares: ShareSnapshot[];
  profiles: ArtistProfile[];
}

const STORE_FILE = path.join(os.tmpdir(), 'soundbrush-community.json');

function loadStore(): StoreState {
  try {
    if (!fs.existsSync(STORE_FILE)) return { posts: [], shares: [], profiles: [] };
    const parsed = JSON.parse(fs.readFileSync(STORE_FILE, 'utf8')) as Partial<StoreState>;
    return {
      posts: Array.isArray(parsed.posts) ? parsed.posts : [],
      shares: Array.isArray(parsed.shares) ? parsed.shares : [],
      profiles: Array.isArray(parsed.profiles) ? parsed.profiles : [],
    };
  } catch {
    return { posts: [], shares: [], profiles: [] };
  }
}

function saveStore(state: StoreState): void {
  try {
    fs.writeFileSync(STORE_FILE, JSON.stringify(state), 'utf8');
  } catch {
    /* ignore disk write failure */
  }
}

function hashToken(token: string): string {
  return crypto.createHash('sha256').update(token).digest('hex');
}

function parseTokens(raw?: string): Set<string> {
  const out = new Set<string>();
  if (!raw) return out;
  for (const part of raw.split(',')) {
    const t = part.trim();
    if (t) out.add(hashToken(t));
  }
  return out;
}

function sanitizeText(v: unknown, maxLen: number): string {
  if (typeof v !== 'string') return '';
  return v.replace(/[<>]/g, '').replace(/\s+/g, ' ').trim().slice(0, maxLen);
}

export function normalizeHandle(v: unknown): string {
  if (typeof v !== 'string') return '';
  return v
    .toLowerCase()
    .replace(/^@+/, '')
    .replace(/[^a-z0-9-]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 32);
}

function sanitizeShapes(raw: unknown): Shape[] | null {
  if (!Array.isArray(raw) || raw.length === 0 || raw.length > 200) return null;
  const out: Shape[] = [];
  for (const s of raw) {
    if (!s || typeof s !== 'object') return null;
    const r = s as Record<string, unknown>;
    if (typeof r.id !== 'string' || typeof r.type !== 'string' || !Array.isArray(r.points) || !r.bbox) return null;
    out.push(s as Shape);
  }
  return out;
}

function sanitizeStyle(raw: unknown): ArtStyle {
  if (raw === 'watercolour' || raw === 'neon' || raw === 'crayon' || raw === 'storybook') return raw;
  return 'plain';
}

function sanitizeSpace(raw: unknown): CommunitySpace {
  if (raw === 'blind' || raw === 'beginners') return raw;
  return 'all';
}

function postHandle(p: CommunityPost): string {
  return p.authorHandle || normalizeHandle(p.authorName) || 'artist';
}

function isPostOwner(p: CommunityPost, viewerHashes: Set<string>, profiles: ArtistProfile[]): boolean {
  if (viewerHashes.size === 0) return false;
  if (viewerHashes.has(p.authorTokenHash)) return true;
  const handle = postHandle(p);
  const prof = profiles.find((pr) => pr.handle === handle);
  return !!prof && !!prof.ownerTokenHash && viewerHashes.has(prof.ownerTokenHash);
}

function publicView(p: CommunityPost, viewerHashes: Set<string>, profiles: ArtistProfile[] = []) {
  const isAuthor = isPostOwner(p, viewerHashes, profiles);
  return {
    id: p.id,
    title: p.title,
    altText: p.altText,
    space: p.space,
    authorName: p.authorName,
    authorHandle: postHandle(p),
    shapes: p.shapes,
    artStyle: p.artStyle,
    createdAt: p.createdAt,
    feedback: p.feedback,
    // Appreciation counts are private to the artist to avoid public popularity rankings.
    ...(isAuthor ? { privateLikes: p.likes, isOwner: true } : {}),
  };
}

function publicProfile(pr: ArtistProfile, posts: CommunityPost[], viewerHashes: Set<string>) {
  const published = posts.filter((p) => p.reports < 3 && postHandle(p) === pr.handle);
  return {
    handle: pr.handle,
    displayName: pr.displayName,
    bio: pr.bio,
    createdAt: pr.createdAt,
    updatedAt: pr.updatedAt,
    drawingCount: published.length,
    ...(pr.ownerTokenHash && viewerHashes.has(pr.ownerTokenHash) ? { isOwner: true } : {}),
  };
}

export function listPosts(spaceRaw: string | null, viewerToken?: string, authorHandleRaw?: string | null): HandlerResult {
  const state = loadStore();
  const viewerHashes = parseTokens(viewerToken);
  const space = spaceRaw === 'blind' || spaceRaw === 'beginners' ? spaceRaw : 'all';
  const handleFilter = normalizeHandle(authorHandleRaw ?? '');
  const visible = state.posts
    .filter((p) => p.reports < 3)
    .filter((p) => space === 'all' || p.space === space)
    .filter((p) => !handleFilter || postHandle(p) === handleFilter)
    .sort((a, b) => b.createdAt.localeCompare(a.createdAt))
    .slice(0, 60)
    .map((p) => publicView(p, viewerHashes, state.profiles));
  return { status: 200, body: { posts: visible } };
}

export function upsertProfile(body: unknown): HandlerResult {
  if (!body || typeof body !== 'object') return { status: 400, body: { error: 'Invalid profile data.' } };
  const b = body as Record<string, unknown>;
  const displayName = sanitizeText(b.displayName, 40);
  const handle = normalizeHandle(b.handle || displayName);
  if (handle.length < 2) return { status: 400, body: { error: 'Choose a handle with at least 2 letters or numbers.' } };
  const name = displayName || handle;
  const bio = sanitizeText(b.bio, 240);
  const providedToken = typeof b.ownerToken === 'string' ? b.ownerToken.trim() : '';

  const state = loadStore();
  const now = new Date().toISOString();
  const existing = state.profiles.find((pr) => pr.handle === handle);

  if (existing) {
    if (existing.ownerTokenHash && (!providedToken || hashToken(providedToken) !== existing.ownerTokenHash)) {
      return { status: 409, body: { error: `The handle @${handle} is already claimed. Pick another handle.` } };
    }
    const ownerToken = providedToken || crypto.randomBytes(16).toString('hex');
    existing.displayName = name;
    existing.bio = bio;
    existing.updatedAt = now;
    if (!existing.ownerTokenHash) existing.ownerTokenHash = hashToken(ownerToken);
    saveStore(state);
    return {
      status: 200,
      body: { profile: publicProfile(existing, state.posts, new Set([existing.ownerTokenHash])), ownerToken },
    };
  }

  const ownerToken = providedToken || crypto.randomBytes(16).toString('hex');
  const profile: ArtistProfile = {
    handle,
    displayName: name,
    bio,
    createdAt: now,
    updatedAt: now,
    ownerTokenHash: hashToken(ownerToken),
  };
  state.profiles.unshift(profile);
  state.profiles = state.profiles.slice(0, 200);
  saveStore(state);
  return {
    status: 201,
    body: { profile: publicProfile(profile, state.posts, new Set([profile.ownerTokenHash])), ownerToken },
  };
}

export function listProfiles(viewerToken?: string): HandlerResult {
  const state = loadStore();
  const viewerHashes = parseTokens(viewerToken);
  // Include implicit profiles for artists who published without creating a bio first.
  const byHandle = new Map<string, ArtistProfile>();
  for (const pr of state.profiles) byHandle.set(pr.handle, pr);
  for (const p of state.posts) {
    if (p.reports >= 3) continue;
    const h = postHandle(p);
    if (!byHandle.has(h)) {
      byHandle.set(h, {
        handle: h,
        displayName: p.authorName,
        bio: '',
        createdAt: p.createdAt,
        updatedAt: p.createdAt,
        ownerTokenHash: '',
      });
    }
  }
  const profiles = [...byHandle.values()]
    .map((pr) => publicProfile(pr, state.posts, viewerHashes))
    .filter((pr) => pr.drawingCount > 0 || pr.bio || pr.isOwner)
    .sort((a, b) => b.drawingCount - a.drawingCount || b.updatedAt.localeCompare(a.updatedAt))
    .slice(0, 80);
  return { status: 200, body: { profiles } };
}

export function getProfile(handleRaw: string, viewerToken?: string): HandlerResult {
  const state = loadStore();
  const viewerHashes = parseTokens(viewerToken);
  const handle = normalizeHandle(handleRaw);
  if (!handle) return { status: 400, body: { error: 'Invalid profile handle.' } };
  const posts = state.posts
    .filter((p) => p.reports < 3 && postHandle(p) === handle)
    .sort((a, b) => b.createdAt.localeCompare(a.createdAt));
  const existing = state.profiles.find((pr) => pr.handle === handle);
  if (!existing && posts.length === 0) {
    return { status: 404, body: { error: `No artist profile found for @${handle}.` } };
  }
  const prof: ArtistProfile = existing ?? {
    handle,
    displayName: posts[0].authorName,
    bio: '',
    createdAt: posts[posts.length - 1].createdAt,
    updatedAt: posts[0].createdAt,
    ownerTokenHash: '',
  };
  return {
    status: 200,
    body: {
      profile: publicProfile(prof, state.posts, viewerHashes),
      posts: posts.map((p) => publicView(p, viewerHashes, state.profiles)),
    },
  };
}

export function createPost(body: unknown): HandlerResult {
  if (!body || typeof body !== 'object') return { status: 400, body: { error: 'Invalid post data.' } };
  const b = body as Record<string, unknown>;
  const shapes = sanitizeShapes(b.shapes);
  if (!shapes) return { status: 400, body: { error: 'Please include at least one drawn shape.' } };
  const title = sanitizeText(b.title, 80) || 'Untitled drawing';
  const altText = sanitizeText(b.altText, 240) || title;
  const authorName = sanitizeText(b.authorName, 40) || 'Artist';
  const authorHandle = normalizeHandle(b.authorHandle || authorName) || 'artist';
  const profileToken = typeof b.profileToken === 'string' ? b.profileToken.trim() : '';
  const space = sanitizeSpace(b.space);
  const artStyle = sanitizeStyle(b.artStyle);
  const id = crypto.randomBytes(6).toString('hex');
  const authorToken = crypto.randomBytes(16).toString('hex');
  const now = new Date().toISOString();

  const state = loadStore();
  let existingProfile = state.profiles.find((pr) => pr.handle === authorHandle);
  if (existingProfile && existingProfile.ownerTokenHash && profileToken && hashToken(profileToken) !== existingProfile.ownerTokenHash) {
    return { status: 403, body: { error: `That profile token does not match @${authorHandle}.` } };
  }
  if (!existingProfile && b.authorHandle) {
    existingProfile = {
      handle: authorHandle,
      displayName: authorName,
      bio: '',
      createdAt: now,
      updatedAt: now,
      ownerTokenHash: profileToken ? hashToken(profileToken) : '',
    };
    state.profiles.unshift(existingProfile);
  } else if (existingProfile) {
    existingProfile.updatedAt = now;
  }

  const post: CommunityPost = {
    id,
    title,
    altText,
    space,
    authorName,
    authorHandle,
    shapes,
    artStyle,
    createdAt: now,
    feedback: [],
    likes: 0,
    authorTokenHash: hashToken(authorToken),
    reports: 0,
  };

  state.posts.unshift(post);
  state.posts = state.posts.slice(0, 200);
  saveStore(state);
  const viewerHashes = parseTokens(profileToken ? `${authorToken},${profileToken}` : authorToken);
  return { status: 201, body: { post: publicView(post, viewerHashes, state.profiles), authorToken } };
}

export function getPost(id: string, viewerToken?: string): HandlerResult {
  const state = loadStore();
  const viewerHashes = parseTokens(viewerToken);
  const post = state.posts.find((p) => p.id === id && p.reports < 3);
  if (!post) return { status: 404, body: { error: 'Artwork not found.' } };
  return { status: 200, body: { post: publicView(post, viewerHashes, state.profiles) } };
}

export function deletePost(id: string, viewerToken?: string): HandlerResult {
  const state = loadStore();
  const viewerHashes = parseTokens(viewerToken);
  const idx = state.posts.findIndex((p) => p.id === id);
  if (idx === -1) return { status: 404, body: { error: 'Artwork not found.' } };
  if (!isPostOwner(state.posts[idx], viewerHashes, state.profiles)) {
    return { status: 403, body: { error: 'Only the artist who published this drawing can remove it.' } };
  }
  state.posts.splice(idx, 1);
  saveStore(state);
  return { status: 200, body: { ok: true } };
}

export function addFeedback(id: string, body: unknown): HandlerResult {
  if (!body || typeof body !== 'object') return { status: 400, body: { error: 'Invalid feedback.' } };
  const b = body as Record<string, unknown>;
  const note = sanitizeText(b.note, 280);
  if (!note) return { status: 400, body: { error: 'Please write a short constructive note.' } };
  const author = sanitizeText(b.author, 40) || 'Fellow artist';
  const focus = b.focus === 'composition' || b.focus === 'shapes' ? b.focus : 'encouragement';

  const state = loadStore();
  const post = state.posts.find((p) => p.id === id && p.reports < 3);
  if (!post) return { status: 404, body: { error: 'Artwork not found.' } };
  const entry: GuidedFeedback = {
    id: crypto.randomBytes(5).toString('hex'),
    author,
    note,
    focus,
    createdAt: new Date().toISOString(),
  };
  post.feedback.push(entry);
  saveStore(state);
  return { status: 201, body: { feedback: entry } };
}

export function appreciatePost(id: string): HandlerResult {
  const state = loadStore();
  const post = state.posts.find((p) => p.id === id && p.reports < 3);
  if (!post) return { status: 404, body: { error: 'Artwork not found.' } };
  post.likes += 1;
  saveStore(state);
  return { status: 200, body: { ok: true } };
}

export function reportPost(id: string): HandlerResult {
  const state = loadStore();
  const post = state.posts.find((p) => p.id === id);
  if (!post) return { status: 404, body: { error: 'Artwork not found.' } };
  post.reports += 1;
  saveStore(state);
  return { status: 200, body: { ok: true } };
}

export function createShareSnapshot(body: unknown): HandlerResult {
  if (!body || typeof body !== 'object') return { status: 400, body: { error: 'Invalid share payload.' } };
  const b = body as Record<string, unknown>;
  const shapes = sanitizeShapes(b.shapes);
  if (!shapes) return { status: 400, body: { error: 'Nothing to share yet.' } };
  const title = sanitizeText(b.title, 80) || 'Shared drawing';
  const altText = sanitizeText(b.altText, 240) || title;
  const artStyle = sanitizeStyle(b.artStyle);
  const id = crypto.randomBytes(8).toString('hex');
  const snap: ShareSnapshot = { id, title, altText, shapes, artStyle, createdAt: new Date().toISOString() };
  const state = loadStore();
  state.shares.unshift(snap);
  state.shares = state.shares.slice(0, 200);
  saveStore(state);
  return { status: 201, body: { id, share: snap } };
}

export function getShareSnapshot(id: string): HandlerResult {
  const state = loadStore();
  const snap = state.shares.find((s) => s.id === id);
  if (!snap) return { status: 404, body: { error: 'Shared drawing link expired or not found.' } };
  return { status: 200, body: { share: snap } };
}
