import { envValidationSchema } from './env.validation';

const base = {
  DATABASE_URL: 'postgres://u:p@localhost:5432/sonder',
  JWT_ACCESS_SECRET: 'a'.repeat(32),
  JWT_REFRESH_SECRET: 'b'.repeat(32),
};
const validate = (env: Record<string, string>) =>
  envValidationSchema.validate({ ...base, ...env }, { allowUnknown: true });

describe('upload storage settings', () => {
  it('defaults to the local folder, with no Supabase settings needed', () => {
    const { error, value } = validate({});
    expect(error).toBeUndefined();
    expect(value).toMatchObject({
      UPLOAD_STORAGE: 'local',
      SUPABASE_BUCKET: 'uploads',
    });
  });

  it('needs the Supabase URL and secret key when Supabase storage is chosen', () => {
    expect(validate({ UPLOAD_STORAGE: 'supabase' }).error).toBeDefined();
    expect(
      validate({
        UPLOAD_STORAGE: 'supabase',
        SUPABASE_URL: 'http://insecure.example.com',
        SUPABASE_SECRET_KEY: 'sb_secret_0123456789abcdef',
      }).error,
    ).toBeDefined();
    expect(
      validate({
        UPLOAD_STORAGE: 'supabase',
        SUPABASE_URL: 'https://proj.supabase.co',
        SUPABASE_SECRET_KEY: 'sb_secret_0123456789abcdef',
      }).error,
    ).toBeUndefined();
  });

  it('rejects an unknown storage kind', () => {
    expect(validate({ UPLOAD_STORAGE: 's3' }).error).toBeDefined();
  });
});
