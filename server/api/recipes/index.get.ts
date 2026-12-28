// His recipes (newest batch first), each with its dish product and ingredients.
export default defineEventHandler(async event => ({ recipes: await listRecipes(uidOf(event)) }))
