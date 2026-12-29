export type UserRole = 'STUDENT' | 'TEACHER' | 'ADMIN'
export type UserStatus = 'active' | 'locked' | 'pending' | 'deactivated'

/**
 * The admin only works with two states.
 * open   = active, or pending (a student who has not bought a course yet; the backend
 *          still blocks their login until the first payment)
 * closed = locked
 * Deactivated accounts are deleted teachers: the backend never lists them.
 */
export type UserStatusFilter = 'ALL' | 'open' | 'closed'

export function isUserOpen(status: UserStatus): boolean {
  return status === 'active' || status === 'pending'
}

export interface UserProfile {
  id: string
  email: string
  full_name: string
  nickname?: string | null
  phone_number?: string | null
  role: UserRole
  avatar_url?: string | null
  status: UserStatus
  is_verified?: boolean
  created_at: string
  updated_at: string
  activation_email_sent?: boolean
}

export interface CreateUserInput {
  full_name: string
  nickname?: string
  email: string
  phone_number?: string
  role: 'TEACHER' | 'ADMIN'
  password: string
  avatar_url?: string
}

export interface UserFilterState {
  search: string
  role: 'ALL' | UserRole
  status: UserStatusFilter
  page: number
  limit: number
}

export interface PaginationInfo {
  page: number
  limit: number
  total: number
  totalPages: number
}

export interface ApiResponse<T = unknown> {
  success: boolean
  message?: string
  data?: T
  pagination?: PaginationInfo
}
