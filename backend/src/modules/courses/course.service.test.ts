import assert from 'node:assert/strict'
import { describe, it } from 'node:test'
import { CourseRequestError, CourseService } from './course.service.js'
import type { CourseRepository } from './course.repository.js'
import type { CourseListFilters } from './course.types.js'

describe('CourseService exception paths', () => {
  it('rejects invalid pagination and filter values before querying the repository', async () => {
    let calls = 0
    const service = new CourseService({
      findCourses: async () => {
        calls += 1
        return { items: [], total: 0, page: 1, limit: 10, totalPages: 0 }
      },
    } as unknown as CourseRepository)

    for (const query of [
      { page: '0' },
      { page: '1.5' },
      { limit: '101' },
      { status: 'deleted' },
      { level: 'expert' },
      { sort: 'random' },
    ]) {
      await assert.rejects(
        service.listManagedCourses(query),
        (error: unknown) => error instanceof CourseRequestError && error.statusCode === 400
      )
    }
    assert.equal(calls, 0)
  })

  it('rejects malformed month input and preserves repository outages as failures', async () => {
    const service = new CourseService({
      getStatisticsBetween: async () => {
        throw new Error('database unavailable')
      },
    } as unknown as CourseRepository)

    for (const month of ['2026-13', '2026-00', '26-01', '2026-1', 202601]) {
      await assert.rejects(
        service.getMonthlyStatistics(month),
        (error: unknown) => error instanceof CourseRequestError && error.statusCode === 400
      )
    }
    await assert.rejects(service.getMonthlyStatistics('2026-12'), /database unavailable/)
  })

  it('returns no teacher courses for an empty assignment and propagates assignment lookup failures', async () => {
    const service = new CourseService({
      findAssignedCourseIds: async () => [],
      findCourses: async (filters: CourseListFilters) => {
        assert.deepEqual(filters.courseIds, [])
        return { items: [], total: 0, page: filters.page, limit: filters.limit, totalPages: 0 }
      },
    } as unknown as CourseRepository)
    assert.deepEqual((await service.listTeacherCourses({}, 'teacher')).items, [])

    const unavailable = new CourseService({
      findAssignedCourseIds: async () => {
        throw new Error('assignment database unavailable')
      },
    } as unknown as CourseRepository)
    await assert.rejects(unavailable.listTeacherCourses({}, 'teacher'), /assignment database unavailable/)
  })
})
