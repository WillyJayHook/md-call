// Both bundles have already been checked by the main process. Atomic exchange
// keeps the installed path intact on failure. Never request elevated privileges.
#include <stdio.h>
#include <unistd.h>
int main(int argc, char **argv) {
  if (argc != 3 || geteuid() == 0) return 2;
  if (renamex_np(argv[1], argv[2], RENAME_SWAP)) { perror("exchange"); return 1; }
  return 0;
}
