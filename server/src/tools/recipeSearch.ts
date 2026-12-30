import { tool } from 'langchain';
import { z } from 'zod';
import { combineAbortSignal, isCallerAbort } from '../utils/toolSignal.js';

const SEARCH_URL = 'https://www.themealdb.com/api/json/v1/1/search.php?s=';
const TIMEOUT_MS = 10_000;
const MAX_INSTRUCTIONS_LENGTH = 1_500;
const INGREDIENT_SLOTS = 20;
const MAX_OTHER_MATCHES = 3;

type MealRecord = Record<string, unknown>;

function cleanText(value: unknown): string {
  return typeof value === 'string' ? value.trim() : '';
}

function isMealRecord(value: unknown): value is MealRecord {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function extractIngredients(meal: MealRecord): string[] {
  const ingredients: string[] = [];
  for (let i = 1; i <= INGREDIENT_SLOTS; i++) {
    const name = cleanText(meal[`strIngredient${i}`]);
    if (!name) continue;
    const measure = cleanText(meal[`strMeasure${i}`]);
    ingredients.push(measure ? `${measure} ${name}` : name);
  }
  return ingredients;
}

export default tool(
  async ({ dish }, config) => {
    let data: unknown;

    try {
      const response = await fetch(`${SEARCH_URL}${encodeURIComponent(dish)}`, {
        signal: combineAbortSignal(config?.signal, TIMEOUT_MS),
      });

      if (!response.ok) {
        throw new Error(`TheMealDB request failed with status ${response.status}.`);
      }

      try {
        data = await response.json();
      } catch (error) {
        if (isCallerAbort(error, config?.signal)) throw error;
        throw new Error('TheMealDB returned invalid JSON.');
      }
    } catch (error) {
      if (isCallerAbort(error, config?.signal)) throw error;
      if (error instanceof Error && error.name === 'TimeoutError') {
        throw new Error('TheMealDB request timed out after 10 seconds.');
      }
      if (error instanceof TypeError) {
        throw new Error('TheMealDB request failed due to a network error.');
      }
      throw error;
    }

    if (!isMealRecord(data) || !('meals' in data)) {
      throw new Error('TheMealDB returned unexpected data.');
    }

    const { meals } = data;
    if (meals !== null && !Array.isArray(meals)) {
      throw new Error('TheMealDB returned unexpected data.');
    }
    if (meals === null || meals.length === 0) {
      throw new Error(`No recipe found for "${dish}".`);
    }

    const first = meals[0];
    if (!isMealRecord(first)) {
      throw new Error('TheMealDB returned unexpected data.');
    }

    const name = cleanText(first.strMeal);
    if (!name) {
      throw new Error('TheMealDB returned unexpected data.');
    }

    const category = cleanText(first.strCategory);
    const cuisine = cleanText(first.strArea);
    const ingredients = extractIngredients(first);
    const instructions = cleanText(first.strInstructions).slice(0, MAX_INSTRUCTIONS_LENGTH);
    const otherMatches = meals
      .slice(1)
      .map((meal) => (isMealRecord(meal) ? cleanText(meal.strMeal) : ''))
      .filter(Boolean)
      .slice(0, MAX_OTHER_MATCHES);

    const lines = [`Name: ${name}`];
    if (category) lines.push(`Category: ${category}`);
    if (cuisine) lines.push(`Cuisine: ${cuisine}`);
    lines.push('Ingredients:');
    lines.push(...(ingredients.length > 0 ? ingredients.map((item) => `- ${item}`) : ['- None listed']));
    lines.push(`Instructions:\n${instructions}`);
    if (otherMatches.length > 0) {
      lines.push(`Other matches: ${otherMatches.join(', ')}`);
    }

    return lines.join('\n');
  },
  {
    name: 'recipe_search',
    description:
      'Searches TheMealDB for a dish recipe and returns ingredients, quantities, and cooking steps; use it when the user asks how to make a dish.',
    schema: z.object({
      dish: z
        .string()
        .trim()
        .min(1)
        .max(80)
        .describe('Dish name to search for, e.g. Arrabiata'),
    }),
  },
);
