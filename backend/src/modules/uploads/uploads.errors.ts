export class UploadRequestError extends Error {
  constructor(
    message: string,
    public readonly status = 400
  ) {
    super(message)
    this.name = 'UploadRequestError'
  }
}
