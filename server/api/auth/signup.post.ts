export default defineEventHandler(() => {
  throw createError({ statusCode: 404, statusMessage: 'Sign up is disabled.' })
})
