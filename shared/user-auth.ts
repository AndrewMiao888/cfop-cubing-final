export type UserProfile = {
  id: string
  displayName: string
  email: string
}

export type UserAuthResponse = {
  configured: boolean
  authenticated: boolean
  user: UserProfile | null
}
