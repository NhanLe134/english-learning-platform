export class NotificationRequestError extends Error {
  status: number

  constructor(message: string, status = 400) {
    super(message)
    this.name = 'NotificationRequestError'
    this.status = status
  }
}
