import { tool } from "langchain";
import { z } from "zod";
import { combineAbortSignal, isCallerAbort } from '../utils/toolSignal.js';

const songSearchSchema = z.object({
    query: z
        .string()
        .trim()
        .min(1, "Song name is required.")
        .max(100, "Song name cannot exceed 100 characters.")
        .describe('Name of the song to search for. Example: "Kesariya"'),

    limit: z
        .number()
        .int()
        .min(1)
        .max(5)
        .default(3)
        .describe("Maximum number of matching songs. Example: 3"),
})

interface ITuneTrack {
    trackName?: string;
    artistName?: string;
    collectionName?: string;
    releaseDate?: string;
    trackTimeMillis?: number;
    trackViewUrl?: string;
}

interface ITuneResponse {
    resultCount: number;
    results: ITuneTrack[];
}

function formatDuration(milliseconds: number): string {
    const totalSeconds = Math.floor(milliseconds / 1000);
    const minutes = Math.floor(totalSeconds / 60);
    const seconds = totalSeconds % 60;

    return `${minutes}:${String(seconds).padStart(2, "0")}`;
}

function formatSong(track: ITuneTrack): string {
    const year =
        track.releaseDate &&
            !Number.isNaN(Date.parse(track.releaseDate))
            ? new Date(track.releaseDate).getUTCFullYear()
            : undefined;

    const duration = typeof track.trackTimeMillis === "number" &&
        Number.isFinite(track.trackTimeMillis) &&
        track.trackTimeMillis >= 0
        ? formatDuration(track.trackTimeMillis)
        : undefined;

    const fields = [
        track.trackName && `Song : ${track.trackName}`,
        track.artistName && `Artist: ${track.artistName}`,
        track.collectionName && `Album: ${track.collectionName}`,
        year !== undefined && `Year: ${year}`,
        duration && `Duration: ${duration}`,
        track.trackViewUrl && `Apple Music: ${track.trackViewUrl}`,
    ].filter(Boolean)

    return fields.join(" | ")
}


async function searchSongs(query: string, limit: number, callerSignal?: AbortSignal): Promise<string> {
    const params = new URLSearchParams({
        term: query,
        media: "music",
        entity: "song",
        country: "IN",
        limit: String(limit)
    });

    const url = `https://itunes.apple.com/search?${params.toString()}`;

    let response: Response;


    try {
        response = await fetch(url, {
            signal: combineAbortSignal(callerSignal, 10_000),
        });
    } catch (error) {
        if (isCallerAbort(error, callerSignal)) {
            throw error;
        }
        if (error instanceof Error && error.name === "TimeoutError") {
            throw new Error("Song search request timed out after 10 seconds.");
        }

        throw new Error(
            `Song search service is currently unavailable: ${
                error instanceof Error ? error.message : "Unknown network error."
            }`
        );
    }


    if (response.status === 403 || response.status === 429) {
        throw new Error("Too many requests. Please try again later.");
    }

    if (!response.ok) {
        throw new Error(`Song search failed with HTTP ${response.status}.`);
    }

    let data: ITuneResponse;

    try {
        data = await response.json();
    } catch (error) {
        if (isCallerAbort(error, callerSignal)) {
            throw error;
        }
        throw new Error("Song search returned invalid JSON data.");
    }


    if (
        typeof data !== "object" ||
        data === null ||
        !("results" in data) ||
        !Array.isArray(data.results) ||
        !data.results.every(
            (item) =>
                typeof item === "object" &&
                item !== null &&
                !Array.isArray(item)
        )
    ) {
        throw new Error("Song search returned unexpected data.");
    }

    const results = data.results as ITuneTrack[];

    if (results.length === 0) {
        throw new Error(`No songs found for "${query}".`);
    }


    const formattedSongs = results
        .map(formatSong)
        .filter((song) => song.length > 0)
        .slice(0, limit);

    if (formattedSongs.length === 0) {
        throw new Error("Song search returned unexpected data.");
    }

    return formattedSongs
        .map((song, index) => `${index + 1}. ${song}`)
        .join("\n");
}


export default  tool(
    async ({ query, limit }, config) => {
        return searchSongs(query, limit, config?.signal)
    }, {
        name: "song_search",
        description:
            "Search for songs by name using Apple Music's Indian catalog. " +
            "Use this tool when the user asks who sang a song, which album " +
            "it belongs to, its release year, duration, or wants matching songs.",

        schema:songSearchSchema
    }
)
