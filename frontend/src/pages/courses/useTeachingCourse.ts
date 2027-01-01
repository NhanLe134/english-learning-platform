import { useEffect, useState } from 'react'
import { useAuth } from '../auth/auth-context'
import { courseApi } from './services/courseApi'
import type { Course } from './types'

export function useTeachingCourse(courseId: string) {
  const { user, accessToken, refreshSession } = useAuth()
  const [course, setCourse] = useState<Course>()
  useEffect(() => {
    if (user?.role !== 'TEACHER' || !courseId || !accessToken) return
    let active = true
    courseApi.teaching(accessToken, async () => (await refreshSession()).accessToken)
      .then(result => {
        if (active) setCourse(result.courses.find(item => item.id === courseId))
      })
      .catch(() => { if (active) setCourse(undefined) })
    return () => { active = false }
  }, [user?.role, accessToken, courseId, refreshSession])
  return course?.id === courseId ? course : undefined
}
