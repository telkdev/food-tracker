// Create a recipe, or re-cook / fix one (recipe_id): recomputes the dish's per-100 g from the cooked weight.
export default defineEventHandler(async (event) => {
  const r = await saveRecipe(uidOf(event), parseOr400(saveRecipeSchema, await readBody(event)))
  if (!r.saved) throw createError({ statusCode: 400, statusMessage: `Unknown ingredients: ${r.needs_choice.map(c => c.name).join(', ')}` })
  return r
})
