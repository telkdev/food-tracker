import { z } from 'zod'
export default defineEventHandler(async event => deletePlanned(uidOf(event), parseOr400(z.uuid(), getRouterParam(event, 'id'))))
