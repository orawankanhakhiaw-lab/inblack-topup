// These six services have build: and no explicit image: in docker-compose.yml.
// Compose v2 tags each build as <project>-<service>:latest.
export const buildServices = Object.freeze(['api-1','api-2','worker','mock-game','mock-pay','web']);

export function verifyBuildImages(run, project, log = console.log) {
 for (const service of buildServices) {
  const tag = project + '-' + service + ':latest';
  // Inspect the newly tagged image, not the image ID of an earlier container.
  // The caller's run() throws on any nonzero exit code.
  run('docker', ['image','inspect','--format','{{.Id}}',tag]);
  log('PASS built image '+tag);
 }
}
