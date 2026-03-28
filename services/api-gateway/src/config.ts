export const config = {
  port: parseInt(process.env.PORT || '3000'),
  uploadServiceHost: process.env.UPLOAD_SERVICE_HOST || 'localhost:50051',
  statusServiceUrl: process.env.STATUS_SERVICE_URL || 'http://localhost:3002',
};
