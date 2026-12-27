import { afterEach, describe, expect, it, vi } from 'vitest';
import recipeSearch from './recipeSearch.js';

describe('recipe_search tool', () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('returns recipe details and up to 3 other matches for a valid dish', async () => {
    const fetchMock = vi.fn().mockResolvedValue(
      new Response(
        JSON.stringify({
          meals: [
            {
              strMeal: 'Spicy Arrabiata Penne',
              strCategory: 'Vegetarian',
              strArea: 'Italian',
              strInstructions: 'Boil pasta. Simmer garlic, chili, and tomatoes. Combine and serve.',
              strIngredient1: 'penne rigate',
              strMeasure1: '1 pound',
              strIngredient2: 'olive oil',
              strMeasure2: '1/4 cup',
            },
            { strMeal: 'Penne Alfredo' },
            { strMeal: 'Pasta Primavera' },
            { strMeal: 'Spaghetti Bolognese' },
            { strMeal: 'Extra Hidden Dish' },
          ],
        }),
        { status: 200 },
      ),
    );
    vi.stubGlobal('fetch', fetchMock);

    const result = await recipeSearch.invoke({ dish: '  Arrabiata Penne  ' });

    expect(fetchMock).toHaveBeenCalledWith(
      'https://www.themealdb.com/api/json/v1/1/search.php?s=Arrabiata%20Penne',
      expect.objectContaining({ signal: expect.any(AbortSignal) }),
    );
    expect(result).toContain('Name: Spicy Arrabiata Penne');
    expect(result).toContain('Category: Vegetarian');
    expect(result).toContain('Cuisine: Italian');
    expect(result).toContain('- 1 pound penne rigate');
    expect(result).toContain('- 1/4 cup olive oil');
    expect(result).toContain('Instructions:\nBoil pasta. Simmer garlic, chili, and tomatoes. Combine and serve.');
    expect(result).toContain('Other matches: Penne Alfredo, Pasta Primavera, Spaghetti Bolognese');
    expect(result).not.toContain('Extra Hidden Dish');
  });

  it('skips empty and null ingredient slots and trims extra spaces', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn().mockResolvedValue(
        new Response(
          JSON.stringify({
            meals: [
              {
                strMeal: 'Simple Toast',
                strCategory: 'Breakfast',
                strArea: 'British',
                strInstructions: 'Toast bread and butter it.',
                strIngredient1: '  bread  ',
                strMeasure1: '  2 slices  ',
                strIngredient2: '   ',
                strMeasure2: '1 tsp',
                strIngredient3: null,
                strMeasure3: null,
                strIngredient4: 'butter',
                strMeasure4: '   ',
              },
            ],
          }),
          { status: 200 },
        ),
      ),
    );

    const result = await recipeSearch.invoke({ dish: 'Toast' });

    expect(result).toContain('- 2 slices bread');
    expect(result).toContain('- butter');
    expect(result).not.toContain('1 tsp');
    expect(result).not.toContain('null');
  });

  it('cuts instructions longer than 1,500 characters', async () => {
    const longInstructions = 'A'.repeat(2_000);
    vi.stubGlobal(
      'fetch',
      vi.fn().mockResolvedValue(
        new Response(
          JSON.stringify({
            meals: [
              {
                strMeal: 'Long Recipe',
                strInstructions: longInstructions,
                strIngredient1: 'flour',
                strMeasure1: '1 cup',
              },
            ],
          }),
          { status: 200 },
        ),
      ),
    );

    const result = await recipeSearch.invoke({ dish: 'Long Recipe' });
    const instructions = result.split('Instructions:\n')[1];

    expect(instructions).toBeDefined();
    expect(instructions.length).toBe(1_500);
    expect(instructions).toBe('A'.repeat(1_500));
  });

  it('throws a clear error when no recipe matches', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn().mockResolvedValue(new Response(JSON.stringify({ meals: null }), { status: 200 })),
    );

    await expect(recipeSearch.invoke({ dish: 'Unknown Dish' })).rejects.toThrow(
      'No recipe found for "Unknown Dish".',
    );
  });

  it('throws a clear error when the response is not ok', async () => {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(new Response(null, { status: 500 })));

    await expect(recipeSearch.invoke({ dish: 'Arrabiata' })).rejects.toThrow(
      'TheMealDB request failed with status 500.',
    );
  });

  it('throws a clear error for unexpected data', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn().mockResolvedValue(new Response(JSON.stringify({ unexpected: true }), { status: 200 })),
    );

    await expect(recipeSearch.invoke({ dish: 'Arrabiata' })).rejects.toThrow(
      'TheMealDB returned unexpected data.',
    );
  });

  it('throws a clear error when the response is not valid JSON', async () => {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(new Response('not json', { status: 200 })));

    await expect(recipeSearch.invoke({ dish: 'Arrabiata' })).rejects.toThrow(
      'TheMealDB returned invalid JSON.',
    );
  });

  it('throws a clear error when the network request fails', async () => {
    vi.stubGlobal('fetch', vi.fn().mockRejectedValue(new TypeError('fetch failed')));

    await expect(recipeSearch.invoke({ dish: 'Arrabiata' })).rejects.toThrow(
      'TheMealDB request failed due to a network error.',
    );
  });

  it('throws a clear error when the request times out', async () => {
    const timeoutError = new DOMException('Timed out', 'TimeoutError');
    vi.stubGlobal('fetch', vi.fn().mockRejectedValue(timeoutError));

    await expect(recipeSearch.invoke({ dish: 'Arrabiata' })).rejects.toThrow(
      'TheMealDB request timed out after 10 seconds.',
    );
  });
});
