import { afterEach, describe, expect, it, vi } from 'vitest';
import airQuality from './airQuality.js';
import arxivSearch from './arxivSearch.js';
import bookSearch from './bookSearch.js';
import codeforcesProfile from './codeforcesProfile.js';
import cryptoPrice from './cryptoPrice.js';
import devArticles from './devArticles.js';
import dictionary from './dictionary.js';
import distanceBetween from './distanceBetween.js';
import dnsLookup from './dnsLookup.js';
import domainLookup from './domainLookup.js';
import githubRepo from './githubRepo.js';
import hackerNewsTopStories from './hackerNewsTopStories.js';
import huggingFaceModelSearch from './huggingFaceModelSearch.js';
import ifscLookup from './ifscLookup.js';
import ipCountry from './ipCountry.js';
import latestNews from './latestNews.js';
import mutualFundNav from './mutualFundNav.js';
import npmPackage from './npmPackage.js';
import onThisDay from './onThisDay.js';
import postalCodeLookup from './postalCodeLookup.js';
import publicHolidays from './publicHolidays.js';
import recentEarthquakes from './recentEarthquakes.js';
import recipeSearch from './recipeSearch.js';
import relatedWords from './relatedWords.js';
import safeJoke from './safeJoke.js';
import songSearch from './songSearch.js';
import tvNextEpisode from './tvNextEpisode.js';
import tvShowInfo from './tvShowInfo.js';
import upcomingContests from './upcomingContests.js';
import weather from './weather.js';
import wikipediaSummary from './wikipediaSummary.js';
import youtubeTranscript from './youtubeTranscript.js';

interface NetworkToolCase {
  name: string;
  invoke: (signal: AbortSignal) => Promise<string>;
  env?: Record<string, string>;
}

const networkTools: NetworkToolCase[] = [
  { name: 'air_quality', invoke: (signal) => airQuality.invoke({ place: 'Delhi' }, { signal }) },
  { name: 'arxiv_search', invoke: (signal) => arxivSearch.invoke({ query: 'transformer', maxResults: 1 }, { signal }) },
  { name: 'book_search', invoke: (signal) => bookSearch.invoke({ query: 'Dune' }, { signal }) },
  { name: 'codeforces_profile', invoke: (signal) => codeforcesProfile.invoke({ handle: 'tourist' }, { signal }) },
  { name: 'crypto_price', invoke: (signal) => cryptoPrice.invoke({ symbol: 'BTC' }, { signal }) },
  { name: 'dev_articles', invoke: (signal) => devArticles.invoke({ tag: 'javascript' }, { signal }) },
  { name: 'dictionary_lookup', invoke: (signal) => dictionary.invoke({ word: 'hello' }, { signal }) },
  { name: 'dns_lookup', invoke: (signal) => dnsLookup.invoke({ domain: 'example.com', type: 'A' }, { signal }) },
  { name: 'domain_lookup', invoke: (signal) => domainLookup.invoke({ domain: 'example.com' }, { signal }) },
  { name: 'github_repo_summary', invoke: (signal) => githubRepo.invoke({ owner: 'facebook', repo: 'react' }, { signal }) },
  { name: 'hacker_news_top_stories', invoke: (signal) => hackerNewsTopStories.invoke({ limit: 2 }, { signal }) },
  { name: 'huggingface_model_search', invoke: (signal) => huggingFaceModelSearch.invoke({ search: 'llama' }, { signal }) },
  { name: 'ifsc_lookup', invoke: (signal) => ifscLookup.invoke({ ifsc: 'HDFC0000001' }, { signal }) },
  { name: 'ip_country', invoke: (signal) => ipCountry.invoke({ ip: '8.8.8.8' }, { signal }) },
  { name: 'latest_news', invoke: (signal) => latestNews.invoke({ query: 'technology', limit: 2 }, { signal }) },
  { name: 'mutual_fund_nav', invoke: (signal) => mutualFundNav.invoke({ schemeName: 'Parag Parikh' }, { signal }) },
  { name: 'npm_package_info', invoke: (signal) => npmPackage.invoke({ packageName: 'express' }, { signal }) },
  { name: 'on_this_day', invoke: (signal) => onThisDay.invoke({ month: 1, day: 26 }, { signal }) },
  { name: 'postal_code_lookup', invoke: (signal) => postalCodeLookup.invoke({ pin: '110001' }, { signal }) },
  {
    name: 'public_holidays',
    env: { CALENDARIFIC_API_KEY: 'test-key' },
    invoke: (signal) => publicHolidays.invoke({ country: 'IN', year: 2026 }, { signal }),
  },
  {
    name: 'recent_earthquakes',
    invoke: (signal) => recentEarthquakes.invoke({ period: 'day', minMagnitude: '4.5' }, { signal }),
  },
  { name: 'recipe_search', invoke: (signal) => recipeSearch.invoke({ dish: 'Arrabiata' }, { signal }) },
  {
    name: 'related_words',
    invoke: (signal) => relatedWords.invoke({ word: 'happy', relation: 'rhymes' }, { signal }),
  },
  { name: 'safe_joke', invoke: (signal) => safeJoke.invoke({}, { signal }) },
  { name: 'song_search', invoke: (signal) => songSearch.invoke({ query: 'Kesariya', limit: 2 }, { signal }) },
  { name: 'tv_next_episode', invoke: (signal) => tvNextEpisode.invoke({ name: 'Panchayat' }, { signal }) },
  { name: 'tv_show_info', invoke: (signal) => tvShowInfo.invoke({ name: 'Panchayat' }, { signal }) },
  { name: 'upcoming_contests', invoke: (signal) => upcomingContests.invoke({ limit: 2 }, { signal }) },
  { name: 'get_current_weather', invoke: (signal) => weather.invoke({ place: 'Pune' }, { signal }) },
  { name: 'wikipedia_summary', invoke: (signal) => wikipediaSummary.invoke({ topic: 'Alan Turing' }, { signal }) },
  {
    name: 'youtube_transcript',
    env: { YOUTUBE_TRANSCRIPT_API_KEY: 'test-key' },
    invoke: (signal) => youtubeTranscript.invoke({ videoId: 'dQw4w9WgXcQ' }, { signal }),
  },
];

describe('network tool abort handling', () => {
  afterEach(() => {
    vi.restoreAllMocks();
    vi.unstubAllEnvs();
    vi.unstubAllGlobals();
  });

  it.each(networkTools)('$name aborts its fetch when the caller signal aborts without reporting a timeout or retrying', async ({ invoke, env }) => {
    if (env) {
      for (const [key, value] of Object.entries(env)) {
        vi.stubEnv(key, value);
      }
    }

    const controller = new AbortController();
    let capturedSignal: AbortSignal | null | undefined;
    const fetchMock = vi.fn((_input: RequestInfo | URL, init?: RequestInit) => {
      capturedSignal = init?.signal;
      return new Promise<Response>((_resolve, reject) => {
        const signal = init?.signal;
        if (!signal) return;
        if (signal.aborted) {
          reject(signal.reason ?? new DOMException('Aborted', 'AbortError'));
          return;
        }
        signal.addEventListener(
          'abort',
          () => reject(signal.reason ?? new DOMException('Aborted', 'AbortError')),
          { once: true },
        );
      });
    });
    vi.stubGlobal('fetch', fetchMock);

    const promise = invoke(controller.signal);
    await vi.waitFor(() => expect(fetchMock).toHaveBeenCalledTimes(1));

    const abortReason = new DOMException('Client stopped generation', 'AbortError');
    controller.abort(abortReason);

    const error = await promise.catch((reason: unknown) => reason);
    expect(capturedSignal?.aborted).toBe(true);
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(error).toBe(abortReason);
    expect(String(error)).not.toMatch(/timed out/i);
  });

  it('distance_between aborts both parallel fetches when the caller signal aborts without reporting a timeout', async () => {
    const controller = new AbortController();
    const capturedSignals: Array<AbortSignal | null | undefined> = [];
    const fetchMock = vi.fn((_input: RequestInfo | URL, init?: RequestInit) => {
      capturedSignals.push(init?.signal);
      return new Promise<Response>((_resolve, reject) => {
        const signal = init?.signal;
        if (!signal) return;
        if (signal.aborted) {
          reject(signal.reason ?? new DOMException('Aborted', 'AbortError'));
          return;
        }
        signal.addEventListener(
          'abort',
          () => reject(signal.reason ?? new DOMException('Aborted', 'AbortError')),
          { once: true },
        );
      });
    });
    vi.stubGlobal('fetch', fetchMock);

    const promise = distanceBetween.invoke({ from: 'Pune', to: 'Goa' }, { signal: controller.signal });
    await vi.waitFor(() => expect(fetchMock).toHaveBeenCalledTimes(2));

    const abortReason = new DOMException('Client stopped generation', 'AbortError');
    controller.abort(abortReason);

    const error = await promise.catch((reason: unknown) => reason);
    expect(capturedSignals.every((signal) => signal?.aborted)).toBe(true);
    expect(fetchMock).toHaveBeenCalledTimes(2);
    expect(error).toBe(abortReason);
    expect(String(error)).not.toMatch(/timed out/i);
  });

  it.each([
    { name: 'codeforces_profile', invoke: (signal: AbortSignal) => codeforcesProfile.invoke({ handle: 'tourist' }, { signal }) },
    { name: 'latest_news', invoke: (signal: AbortSignal) => latestNews.invoke({ query: 'technology', limit: 2 }, { signal }) },
    { name: 'recipe_search', invoke: (signal: AbortSignal) => recipeSearch.invoke({ dish: 'Arrabiata' }, { signal }) },
    { name: 'song_search', invoke: (signal: AbortSignal) => songSearch.invoke({ query: 'Kesariya', limit: 2 }, { signal }) },
    { name: 'tv_next_episode', invoke: (signal: AbortSignal) => tvNextEpisode.invoke({ name: 'Panchayat' }, { signal }) },
    { name: 'upcoming_contests', invoke: (signal: AbortSignal) => upcomingContests.invoke({ limit: 2 }, { signal }) },
  ])('$name propagates caller abort while reading the response body', async ({ invoke }) => {
    const controller = new AbortController();
    const abortReason = new DOMException('Client stopped generation', 'AbortError');
    const fetchMock = vi.fn(async (_input: RequestInfo | URL, init?: RequestInit) => {
      const signal = init?.signal;
      const body = new ReadableStream<Uint8Array>({
        start(streamController) {
          signal?.addEventListener(
            'abort',
            () => {
              streamController.error(signal.reason ?? abortReason);
            },
            { once: true },
          );
          queueMicrotask(() => controller.abort(abortReason));
        },
      });
      return new Response(body, { status: 200, headers: { 'Content-Type': 'application/json' } });
    });
    vi.stubGlobal('fetch', fetchMock);

    const error = await invoke(controller.signal).catch((reason: unknown) => reason);
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(error).toBe(abortReason);
    expect(String(error)).not.toMatch(/timed out|network|invalid|could not read/i);
  });
});
