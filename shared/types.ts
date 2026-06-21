export interface QueryPayload {
  type: 'query';
  queryId: string;
  text: string;
}

export interface StreamTokenPacket {
  type: 'token';
  queryId: string;
  token: string;
  status: 'generating' | 'done';
}

export interface Citation {
  filename: string;
  pageNumber: number;
}

export interface CitationPacket {
  type: 'citation';
  queryId: string;
  citations: Citation[];
}

export interface TelemetryPacket {
  type: 'telemetry';
  pingId: string;
  timestamp: number;
}

export interface UploadPacket {
  type: 'upload';
  filename: string;
  data: string; // Base64 encoded file content
}

export interface AbortPayload {
  type: 'abort';
  queryId: string;
}

export type P2PPacket = QueryPayload | StreamTokenPacket | CitationPacket | TelemetryPacket | UploadPacket | AbortPayload;
