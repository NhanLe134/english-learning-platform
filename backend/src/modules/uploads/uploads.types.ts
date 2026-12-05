export interface UploadedImageResult {
  url: string
  public_id: string
  width: number
  height: number
  format: string
  bytes: number
}

export interface UploadedAudioResult {
  url: string
  public_id: string
  format: string
  bytes: number
  duration?: number
}
