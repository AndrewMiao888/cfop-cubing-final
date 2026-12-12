import { authenticatedUser, userAuthConfigured } from '../../utils/user-auth'

export default defineEventHandler(async event => {
  setHeader(event, 'Cache-Control', 'private, no-store')
  setHeader(event, 'Vary', 'Cookie')
  const configured = userAuthConfigured()
  const user = configured ? await authenticatedUser(event) : null
  return { configured, authenticated: !!user, user }
})
