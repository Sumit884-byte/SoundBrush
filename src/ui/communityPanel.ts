import type { App } from '../app.ts';
import type { ArtStyle } from '../core/artStyles.ts';
import { colorInfo } from '../core/colors.ts';
import { summarizeScene } from '../core/describe.ts';
import { shapePath } from '../core/render.ts';
import type { Shape } from '../core/types.ts';
import { builtInAltText } from '../ai/client.ts';
import { openDialog } from './dialogs.ts';
import { byId, h } from './dom.ts';

interface GuidedFeedback {
  id: string;
  author: string;
  note: string;
  focus: 'composition' | 'shapes' | 'encouragement';
  createdAt: string;
}

interface CommunityPost {
  id: string;
  title: string;
  altText: string;
  space: 'blind' | 'beginners' | 'all';
  authorName: string;
  authorHandle: string;
  shapes: Shape[];
  artStyle: ArtStyle;
  createdAt: string;
  feedback: GuidedFeedback[];
  privateLikes?: number;
  isOwner?: boolean;
}

interface ArtistProfile {
  handle: string;
  displayName: string;
  bio: string;
  drawingCount: number;
  isOwner?: boolean;
}

interface StoredProfile {
  handle: string;
  displayName: string;
  bio: string;
  ownerToken: string;
}

const TOKENS_KEY = 'soundbrush.community.tokens.v1';
const PROFILE_KEY = 'soundbrush.artist.profile.v1';

function readTokens(): Record<string, string> {
  try {
    return JSON.parse(localStorage.getItem(TOKENS_KEY) || '{}') as Record<string, string>;
  } catch {
    return {};
  }
}

function saveToken(postId: string, token: string): void {
  try {
    const map = readTokens();
    map[postId] = token;
    localStorage.setItem(TOKENS_KEY, JSON.stringify(map));
  } catch {
    /* ignore storage limits */
  }
}

function readStoredProfile(): StoredProfile | null {
  try {
    const raw = localStorage.getItem(PROFILE_KEY);
    if (!raw) return null;
    const p = JSON.parse(raw) as Partial<StoredProfile>;
    if (!p.handle) return null;
    return {
      handle: p.handle,
      displayName: p.displayName || p.handle,
      bio: p.bio || '',
      ownerToken: p.ownerToken || '',
    };
  } catch {
    return null;
  }
}

function saveStoredProfile(profile: StoredProfile): void {
  try {
    localStorage.setItem(PROFILE_KEY, JSON.stringify(profile));
  } catch {
    /* ignore storage limits */
  }
}

function authHeaders(): Record<string, string> {
  const list = Object.values(readTokens());
  const prof = readStoredProfile();
  if (prof?.ownerToken) list.push(prof.ownerToken);
  return list.length ? { 'x-author-tokens': list.join(',') } : {};
}

function profileUrl(handle: string): string {
  return `${window.location.origin}${window.location.pathname}#profile=${encodeURIComponent(handle)}`;
}

function renderThumb(shapes: Shape[]): SVGSVGElement {
  const ns = 'http://www.w3.org/2000/svg';
  const svg = document.createElementNS(ns, 'svg');
  svg.setAttribute('viewBox', '0 0 1000 1000');
  svg.setAttribute('class', 'gallery-thumb');
  svg.setAttribute('aria-hidden', 'true');
  for (const s of shapes) {
    const p = document.createElementNS(ns, 'path');
    p.setAttribute('d', shapePath(s));
    p.setAttribute('fill', 'none');
    p.setAttribute('stroke', s.customHex ?? colorInfo(s.color).hex);
    p.setAttribute('stroke-width', '24');
    p.setAttribute('stroke-linecap', 'round');
    svg.append(p);
  }
  return svg;
}

function encodeInlineShare(payload: { title: string; altText: string; shapes: readonly Shape[]; artStyle: ArtStyle }): string {
  const bytes = new TextEncoder().encode(JSON.stringify(payload));
  let bin = '';
  for (const b of bytes) bin += String.fromCharCode(b);
  return btoa(bin).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

function decodeInlineShare(raw: string): { title: string; altText: string; shapes: Shape[]; artStyle: ArtStyle } | null {
  try {
    const padded = raw.replace(/-/g, '+').replace(/_/g, '/') + '==='.slice((raw.length + 3) % 4);
    const bin = atob(padded);
    const bytes = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
    const parsed = JSON.parse(new TextDecoder().decode(bytes)) as { title?: string; altText?: string; shapes?: Shape[]; artStyle?: ArtStyle };
    if (!Array.isArray(parsed.shapes) || parsed.shapes.length === 0) return null;
    return {
      title: parsed.title || 'Shared drawing',
      altText: parsed.altText || '',
      shapes: parsed.shapes,
      artStyle: parsed.artStyle || 'plain',
    };
  } catch {
    return null;
  }
}

let profileOpener: ((handle: string) => Promise<void>) | null = null;

export function mountCommunity(app: App): void {
  const dlg = byId<HTMLDialogElement>('dlg-community');
  const profDlg = byId<HTMLDialogElement>('dlg-profile');
  const shareUrlInput = byId<HTMLInputElement>('share-url');
  const shareBox = byId('share-result');
  const spaceSelect = byId<HTMLSelectElement>('community-space');
  const feed = byId<HTMLUListElement>('community-feed');
  const dirList = byId<HTMLUListElement>('profile-directory');
  const pubForm = byId<HTMLFormElement>('community-publish-form');
  const pubTitle = byId<HTMLInputElement>('community-title');
  const pubAuthor = byId<HTMLInputElement>('community-author');
  const pubSpace = byId<HTMLSelectElement>('community-post-space');
  const pubAlt = byId<HTMLTextAreaElement>('community-alt');

  const profForm = byId<HTMLFormElement>('profile-form');
  const profName = byId<HTMLInputElement>('profile-name');
  const profHandle = byId<HTMLInputElement>('profile-handle');
  const profBio = byId<HTMLTextAreaElement>('profile-bio');
  const profStatus = byId('profile-status');

  const viewTitle = byId('dlg-profile-title');
  const viewHandle = byId('profile-view-handle');
  const viewBio = byId('profile-view-bio');
  const viewCount = byId('profile-view-count');
  const viewPosts = byId<HTMLUListElement>('profile-view-posts');
  let activeProfileHandle = '';

  const copyText = async (text: string, doneMsg: string) => {
    try {
      await navigator.clipboard.writeText(text);
      app.earcon('success');
      app.say(doneMsg, { importance: 'essential' });
    } catch {
      app.say(`Link: ${text}`, { importance: 'essential' });
    }
  };

  const syncProfileForm = () => {
    const p = readStoredProfile();
    if (!p) {
      profStatus.textContent = 'No profile saved yet. Pick a name and handle to create yours.';
      return;
    }
    profName.value = p.displayName;
    profHandle.value = p.handle;
    profBio.value = p.bio;
    if (!pubAuthor.value.trim()) pubAuthor.value = p.displayName;
    profStatus.textContent = `Signed in as ${p.displayName} (@${p.handle}). Published drawings appear on your profile.`;
  };

  const buildPostItem = (post: CommunityPost, onChanged: () => Promise<void>, sourceDlg: HTMLDialogElement): HTMLLIElement => {
    const exploreBtn = h('button', { type: 'button', class: 'btn btn-primary' }, 'Open & explore');
    const scanBtn = h('button', { type: 'button', class: 'btn' }, 'Audio scan');
    const likeBtn = h(
      'button',
      { type: 'button', class: 'btn' },
      post.privateLikes !== undefined ? `Appreciated (${post.privateLikes} private)` : 'Send appreciation',
    );
    const reportBtn = h('button', { type: 'button', class: 'btn' }, 'Report');
    const authorBtn = h(
      'button',
      { type: 'button', class: 'author-link', 'aria-label': `View profile of ${post.authorName} (@${post.authorHandle})` },
      `${post.authorName} (@${post.authorHandle})`,
    );

    authorBtn.addEventListener('click', () => {
      if (sourceDlg.open) sourceDlg.close();
      void openProfile(post.authorHandle);
    });

    exploreBtn.addEventListener('click', () => {
      app.loadDrawing(post.shapes, post.title);
      app.settings.set({ artStyle: post.artStyle || 'plain' });
      app.setMode('explore', false);
      sourceDlg.close();
      app.earcon('open');
      app.say(`Opened shared artwork "${post.title}" by ${post.authorName} in explore mode. ${post.altText}`, { importance: 'essential' });
    });

    scanBtn.addEventListener('click', () => {
      app.audio.scanScene(post.shapes);
      app.say(`${post.title}: ${summarizeScene(post.shapes)}`, { importance: 'essential' });
    });

    likeBtn.addEventListener('click', async () => {
      const r = await fetch(`/api/community/${post.id}/like`, { method: 'POST' });
      if (r.ok) {
        likeBtn.disabled = true;
        likeBtn.textContent = 'Appreciation sent privately';
        app.earcon('success');
        app.say('Appreciation sent quietly to the artist.', { importance: 'essential' });
      }
    });

    reportBtn.addEventListener('click', async () => {
      await fetch(`/api/community/${post.id}/report`, { method: 'POST' });
      app.say('Reported for review. Thank you.', { importance: 'essential' });
      void onChanged();
    });

    const buttons: HTMLElement[] = [exploreBtn, scanBtn, likeBtn];
    if (post.isOwner) {
      const delBtn = h('button', { type: 'button', class: 'btn btn-danger' }, 'Unpublish');
      delBtn.addEventListener('click', async () => {
        const r = await fetch(`/api/community/${post.id}`, {
          method: 'DELETE',
          headers: authHeaders(),
        });
        if (r.ok) {
          app.earcon('delete');
          app.say(`Removed "${post.title}" from your profile and showcase.`, { importance: 'essential' });
          void onChanged();
        }
      });
      buttons.push(delBtn);
    }
    buttons.push(reportBtn);

    const noteInput = h('input', {
      type: 'text',
      'aria-label': `Feedback note for ${post.title}`,
      placeholder: 'Share encouraging, constructive feedback…',
      maxlength: '280',
    }) as HTMLInputElement;
    const focusSel = h(
      'select',
      { 'aria-label': 'Feedback focus' },
      h('option', { value: 'encouragement' }, 'Encouragement'),
      h('option', { value: 'shapes' }, 'Shapes & form'),
      h('option', { value: 'composition' }, 'Composition'),
    ) as HTMLSelectElement;
    const fbForm = h('form', { class: 'button-row' }, focusSel, noteInput, h('button', { type: 'submit', class: 'btn' }, 'Send note'));
    fbForm.addEventListener('submit', async (ev) => {
      ev.preventDefault();
      if (!noteInput.value.trim()) return;
      const stored = readStoredProfile();
      const r = await fetch(`/api/community/${post.id}/feedback`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          author: stored?.displayName || pubAuthor.value.trim() || 'Fellow artist',
          note: noteInput.value.trim(),
          focus: focusSel.value,
        }),
      });
      if (r.ok) {
        noteInput.value = '';
        app.earcon('success');
        app.say('Feedback shared.', { importance: 'essential' });
        void onChanged();
      }
    });

    const fbList = h(
      'ul',
      { class: 'help-list small' },
      ...post.feedback.slice(-4).map((f) => h('li', {}, `${f.author} (${f.focus}): ${f.note}`)),
    );

    return h(
      'li',
      { class: 'gallery-item community-item' },
      renderThumb(post.shapes),
      h(
        'div',
        {},
        h('h3', {}, post.title),
        h('p', { class: 'small' }, 'By ', authorBtn, ` · Space: ${post.space}`),
        h('p', { class: 'small' }, post.altText),
        h('div', { class: 'button-row' }, ...buttons),
        ...(post.feedback.length ? [fbList] : []),
        fbForm,
      ),
    ) as HTMLLIElement;
  };

  const refreshDirectory = async () => {
    try {
      const res = await fetch('/api/profiles', { headers: authHeaders() });
      if (!res.ok) throw new Error();
      const data = (await res.json()) as { profiles: ArtistProfile[] };
      if (!data.profiles.length) {
        dirList.replaceChildren(h('li', { class: 'empty' }, 'No artist profiles yet. Save yours above and publish your first drawing!'));
        return;
      }
      dirList.replaceChildren(
        ...data.profiles.map((pr) => {
          const btn = h(
            'button',
            { type: 'button', class: 'btn' },
            `${pr.displayName} (@${pr.handle}) · ${pr.drawingCount}`,
          );
          btn.addEventListener('click', () => {
            if (dlg.open) dlg.close();
            void openProfile(pr.handle);
          });
          return h('li', {}, btn);
        }),
      );
    } catch {
      dirList.replaceChildren(h('li', { class: 'empty' }, 'Artist directory is unavailable offline.'));
    }
  };

  const refreshFeed = async () => {
    feed.replaceChildren(h('li', { class: 'empty' }, 'Loading studio showcase…'));
    void refreshDirectory();
    try {
      const res = await fetch(`/api/community?space=${encodeURIComponent(spaceSelect.value)}`, {
        headers: authHeaders(),
      });
      if (!res.ok) throw new Error();
      const data = (await res.json()) as { posts: CommunityPost[] };
      if (!data.posts.length) {
        feed.replaceChildren(h('li', { class: 'empty' }, 'No community drawings in this space yet. Publish yours above to start!'));
        return;
      }
      feed.replaceChildren(...data.posts.map((post) => buildPostItem(post, refreshFeed, dlg)));
    } catch {
      feed.replaceChildren(h('li', { class: 'empty' }, 'Community showcase needs a connection to the local server. You can still create direct friend-share links above.'));
    }
  };

  const openProfile = async (handle: string) => {
    const clean = handle.trim().toLowerCase().replace(/^@+/, '');
    if (!clean) return;
    activeProfileHandle = clean;
    viewTitle.textContent = 'Loading profile…';
    viewHandle.textContent = `@${clean}`;
    viewBio.textContent = '';
    viewCount.textContent = '';
    viewPosts.replaceChildren(h('li', { class: 'empty' }, 'Loading published drawings…'));
    void openDialog(profDlg, undefined, { quiet: true });

    const load = async () => {
      try {
        const res = await fetch(`/api/profiles/${encodeURIComponent(clean)}`, { headers: authHeaders() });
        const data = (await res.json().catch(() => ({}))) as { profile?: ArtistProfile; posts?: CommunityPost[]; error?: string };
        if (!res.ok || !data.profile) {
          viewTitle.textContent = `@${clean}`;
          viewBio.textContent = data.error || 'No drawings published on this profile yet.';
          viewCount.textContent = '0 published drawings';
          viewPosts.replaceChildren(h('li', { class: 'empty' }, 'Publish a drawing from Share & community to show it here.'));
          return;
        }
        const pr = data.profile;
        const posts = data.posts ?? [];
        viewTitle.textContent = pr.isOwner ? `${pr.displayName} (your profile)` : pr.displayName;
        viewHandle.textContent = `@${pr.handle}`;
        viewBio.textContent = pr.bio || 'No bio added yet.';
        viewCount.textContent = `${posts.length} published ${posts.length === 1 ? 'drawing' : 'drawings'}`;
        if (!posts.length) {
          viewPosts.replaceChildren(h('li', { class: 'empty' }, 'No published drawings yet.'));
        } else {
          viewPosts.replaceChildren(...posts.map((post) => buildPostItem(post, load, profDlg)));
        }
        app.say(`Opened profile for ${pr.displayName}, ${posts.length} published ${posts.length === 1 ? 'drawing' : 'drawings'}.`, { importance: 'essential' });
      } catch {
        viewTitle.textContent = `@${clean}`;
        viewBio.textContent = 'Could not load this profile right now.';
        viewPosts.replaceChildren();
      }
    };

    await load();
  };

  profileOpener = openProfile;

  profForm.addEventListener('submit', async (e) => {
    e.preventDefault();
    const displayName = profName.value.trim();
    const handle = profHandle.value.trim() || displayName;
    const bio = profBio.value.trim();
    const existing = readStoredProfile();
    try {
      const res = await fetch('/api/profiles', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          displayName,
          handle,
          bio,
          ...(existing && existing.handle === handle.toLowerCase().replace(/^@+/, '') ? { ownerToken: existing.ownerToken } : {}),
        }),
      });
      const data = (await res.json().catch(() => ({}))) as { profile?: ArtistProfile; ownerToken?: string; error?: string };
      if (!res.ok || !data.profile) {
        profStatus.textContent = data.error || 'Could not save profile.';
        app.say(profStatus.textContent, { importance: 'essential' });
        return;
      }
      saveStoredProfile({
        handle: data.profile.handle,
        displayName: data.profile.displayName,
        bio: data.profile.bio,
        ownerToken: data.ownerToken || existing?.ownerToken || '',
      });
      profHandle.value = data.profile.handle;
      profName.value = data.profile.displayName;
      pubAuthor.value = data.profile.displayName;
      profStatus.textContent = `Saved! Your public profile link is #profile=${data.profile.handle}.`;
      app.earcon('save');
      app.say(`Profile saved for ${data.profile.displayName}.`, { importance: 'essential' });
      void refreshDirectory();
    } catch {
      profStatus.textContent = 'Could not connect to server to save profile.';
      app.say(profStatus.textContent, { importance: 'essential' });
    }
  });

  byId('btn-view-my-profile').addEventListener('click', () => {
    const p = readStoredProfile();
    if (!p) {
      profStatus.textContent = 'Save your profile first so it has a handle.';
      profName.focus();
      return;
    }
    dlg.close();
    void openProfile(p.handle);
  });

  byId('btn-copy-profile-link').addEventListener('click', () => {
    const p = readStoredProfile();
    if (!p) {
      profStatus.textContent = 'Save your profile first to get your profile link.';
      profName.focus();
      return;
    }
    void copyText(profileUrl(p.handle), 'Your profile link copied.');
  });

  byId('profile-view-copy').addEventListener('click', () => {
    if (!activeProfileHandle) return;
    void copyText(profileUrl(activeProfileHandle), 'Artist profile link copied.');
  });

  byId('profile-view-back').addEventListener('click', () => {
    profDlg.close();
    syncProfileForm();
    void refreshFeed();
    void openDialog(dlg, undefined, { quiet: true });
  });

  byId('btn-my-profile').addEventListener('click', () => {
    const p = readStoredProfile();
    if (p) {
      app.earcon('gallery');
      void openProfile(p.handle);
      return;
    }
    syncProfileForm();
    pubTitle.value = app.drawingTitle || '';
    pubAlt.value = app.scene.size ? builtInAltText(app.scene.all) : '';
    shareBox.hidden = true;
    app.earcon('gallery');
    void refreshFeed();
    void openDialog(dlg, undefined, { quiet: true });
    profName.focus();
  });

  byId('btn-community').addEventListener('click', () => {
    syncProfileForm();
    pubTitle.value = app.drawingTitle || '';
    pubAlt.value = app.scene.size ? builtInAltText(app.scene.all) : '';
    shareBox.hidden = true;
    app.earcon('gallery');
    void refreshFeed();
    void openDialog(dlg, undefined, { quiet: true });
  });

  spaceSelect.addEventListener('change', () => void refreshFeed());

  byId('share-link-btn').addEventListener('click', async () => {
    if (app.scene.size === 0) {
      app.say('Draw something first before sharing a link.', { importance: 'essential' });
      return;
    }
    const payload = {
      title: app.drawingTitle || 'Shared drawing',
      altText: builtInAltText(app.scene.all),
      shapes: app.scene.all,
      artStyle: app.artStyle,
    };
    let url = `${window.location.origin}${window.location.pathname}#share=data:${encodeInlineShare(payload)}`;
    try {
      const res = await fetch('/api/community/share', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
      });
      if (res.ok) {
        const data = (await res.json()) as { id?: string };
        if (data.id) url = `${window.location.origin}${window.location.pathname}#share=${data.id}`;
      }
    } catch {
      /* keep self-contained URL hash */
    }
    shareUrlInput.value = url;
    shareBox.hidden = false;
    app.earcon('save');
    app.say('Share link created. Copy and send it to a friend.', { importance: 'essential' });
  });

  byId('share-copy-btn').addEventListener('click', async () => {
    try {
      await navigator.clipboard.writeText(shareUrlInput.value);
      app.earcon('success');
      app.say('Share link copied.', { importance: 'essential' });
    } catch {
      shareUrlInput.select();
      app.say('Share link selected; copy with Control C.', { importance: 'essential' });
    }
  });

  pubForm.addEventListener('submit', async (e) => {
    e.preventDefault();
    if (app.scene.size === 0) {
      app.say('Draw something first before publishing to your profile.', { importance: 'essential' });
      return;
    }
    const stored = readStoredProfile();
    const authorName = pubAuthor.value.trim() || stored?.displayName || 'Artist';
    const authorHandle = stored?.handle || authorName;
    try {
      const res = await fetch('/api/community', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          title: pubTitle.value.trim() || app.drawingTitle || 'Untitled',
          authorName,
          authorHandle,
          ...(stored?.ownerToken ? { profileToken: stored.ownerToken } : {}),
          space: pubSpace.value,
          altText: pubAlt.value.trim() || builtInAltText(app.scene.all),
          shapes: app.scene.all,
          artStyle: app.artStyle,
        }),
      });
      const data = (await res.json().catch(() => ({}))) as { post?: CommunityPost; authorToken?: string; error?: string };
      if (!res.ok || !data.post) {
        app.say(data.error || 'Could not publish right now.', { importance: 'essential' });
        return;
      }
      if (data.authorToken) saveToken(data.post.id, data.authorToken);
      app.earcon('save');
      app.say(`Published "${data.post.title}" to @${data.post.authorHandle} and the showcase.`, { importance: 'essential' });
      void refreshFeed();
    } catch {
      app.say('Could not connect to community showcase.', { importance: 'essential' });
    }
  });
}

/** If launched via `#share=...` or `#profile=...`, open the drawing or artist profile directly. */
export async function checkSharedHash(app: App): Promise<boolean> {
  const hash = window.location.hash || '';
  if (hash.startsWith('#profile=')) {
    const handle = decodeURIComponent(hash.slice('#profile='.length));
    if (handle && profileOpener) {
      setTimeout(() => void profileOpener?.(handle), 50);
      return true;
    }
    return false;
  }
  if (!hash.startsWith('#share=')) return false;
  const spec = hash.slice('#share='.length);
  if (spec.startsWith('data:')) {
    const snap = decodeInlineShare(spec.slice(5));
    if (!snap) return false;
    app.loadDrawing(snap.shapes, snap.title);
    app.settings.set({ artStyle: snap.artStyle });
    app.setMode('explore', false);
    app.say(`Opened shared drawing "${snap.title}". ${snap.altText}`, { importance: 'essential' });
    return true;
  }
  try {
    const res = await fetch(`/api/community/share/${encodeURIComponent(spec)}`);
    if (!res.ok) return false;
    const data = (await res.json()) as { share?: { title: string; altText: string; shapes: Shape[]; artStyle: ArtStyle } };
    if (!data.share) return false;
    app.loadDrawing(data.share.shapes, data.share.title);
    app.settings.set({ artStyle: data.share.artStyle });
    app.setMode('explore', false);
    app.say(`Opened shared drawing "${data.share.title}". ${data.share.altText}`, { importance: 'essential' });
    return true;
  } catch {
    return false;
  }
}
