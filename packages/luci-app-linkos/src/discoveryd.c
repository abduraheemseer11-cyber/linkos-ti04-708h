/*
 * linkos-discoveryd: answers UDP 10001 discovery probes (protocol v1) so that
 * discovery tools can list this router. "-s" sends a probe and prints the
 * replies as JSON.
 */
#include <arpa/inet.h>
#include <net/if.h>
#include <netinet/in.h>
#include <stdint.h>
#include <stdio.h>
#include <stdlib.h>
#include <string.h>
#include <sys/ioctl.h>
#include <sys/socket.h>
#include <sys/sysinfo.h>
#include <sys/time.h>
#include <time.h>
#include <unistd.h>

#define PORT 10001
#define GROUP "233.89.188.1"

static const char *ifname = "br-lan";
static const char *model = "TI04-708H";
static const char *version = "LinkOS.ipq40xx.v1.0.0";
static const char *essid = "";

static size_t tlv(uint8_t *p, size_t off, size_t max, uint8_t type, const void *v, size_t len)
{
	if (off + 3 + len > max)
		return off;
	p[off] = type;
	p[off + 1] = len >> 8;
	p[off + 2] = len & 0xff;
	memcpy(p + off + 3, v, len);
	return off + 3 + len;
}

static size_t build_reply(int fd, uint8_t *out, size_t max)
{
	struct ifreq ifr;
	uint8_t mac[6] = {0}, macip[10];
	struct in_addr ip = {0};
	struct sysinfo si;
	char host[65] = "";
	uint32_t up = 0;
	uint8_t wmode = 3; /* access point */
	size_t off = 4;

	memset(&ifr, 0, sizeof(ifr));
	snprintf(ifr.ifr_name, IFNAMSIZ, "%s", ifname);
	if (ioctl(fd, SIOCGIFHWADDR, &ifr) == 0)
		memcpy(mac, ifr.ifr_hwaddr.sa_data, 6);
	if (ioctl(fd, SIOCGIFADDR, &ifr) == 0)
		ip = ((struct sockaddr_in *)&ifr.ifr_addr)->sin_addr;
	memcpy(macip, mac, 6);
	memcpy(macip + 6, &ip, 4);
	gethostname(host, sizeof(host) - 1);
	if (sysinfo(&si) == 0)
		up = htonl(si.uptime);

	off = tlv(out, off, max, 0x01, mac, 6);
	off = tlv(out, off, max, 0x02, macip, 10);
	off = tlv(out, off, max, 0x03, version, strlen(version));
	off = tlv(out, off, max, 0x0a, &up, 4);
	off = tlv(out, off, max, 0x0b, host, strlen(host));
	off = tlv(out, off, max, 0x0c, model, strlen(model));
	off = tlv(out, off, max, 0x0d, essid, strlen(essid));
	off = tlv(out, off, max, 0x0e, &wmode, 1);

	out[0] = 1;
	out[1] = 0;
	out[2] = (off - 4) >> 8;
	out[3] = (off - 4) & 0xff;
	return off;
}

static void json_str(const uint8_t *s, size_t n)
{
	putchar('"');
	for (size_t i = 0; i < n; i++) {
		if (s[i] == '"' || s[i] == '\\')
			printf("\\%c", s[i]);
		else if (s[i] < 0x20 || s[i] >= 0x7f)
			putchar('?');
		else
			putchar(s[i]);
	}
	putchar('"');
}

static void print_device(const uint8_t *b, size_t n, const struct sockaddr_in *from, int *count)
{
	printf("%s{\"ip\":\"%s\"", (*count)++ ? "," : "", inet_ntoa(from->sin_addr));
	for (size_t off = 4; off + 3 <= n;) {
		uint8_t type = b[off];
		size_t len = (b[off + 1] << 8) | b[off + 2];
		const uint8_t *v = b + off + 3;
		const char *key = NULL;

		if (off + 3 + len > n)
			break;
		if (type == 0x02 && len == 10)
			printf(",\"mac\":\"%02X:%02X:%02X:%02X:%02X:%02X\"", v[0], v[1], v[2], v[3], v[4], v[5]);
		if (type == 0x03) key = "version";
		if (type == 0x0b) key = "name";
		if (type == 0x0c) key = "model";
		if (type == 0x0d) key = "essid";
		if (key) {
			printf(",\"%s\":", key);
			json_str(v, len);
		}
		off += 3 + len;
	}
	putchar('}');
}

int main(int argc, char **argv)
{
	int opt, scan = 0, one = 1, count = 0;
	uint8_t in[1500], out[512];
	struct sockaddr_in addr = { .sin_family = AF_INET };

	while ((opt = getopt(argc, argv, "si:m:v:e:")) != -1) {
		switch (opt) {
		case 's': scan = 1; break;
		case 'i': ifname = optarg; break;
		case 'm': model = optarg; break;
		case 'v': version = optarg; break;
		case 'e': essid = optarg; break;
		default: return 2;
		}
	}

	int fd = socket(AF_INET, SOCK_DGRAM, 0);
	if (fd < 0) {
		perror("socket");
		return 1;
	}
	setsockopt(fd, SOL_SOCKET, SO_REUSEADDR, &one, sizeof(one));
	setsockopt(fd, SOL_SOCKET, SO_BROADCAST, &one, sizeof(one));
	/* never listen or talk outside the chosen interface (keeps WAN closed) */
	if (setsockopt(fd, SOL_SOCKET, SO_BINDTODEVICE, ifname, strlen(ifname)) < 0) {
		perror("SO_BINDTODEVICE");
		return 1;
	}

	if (scan) {
		const uint8_t probe[4] = {1, 0, 0, 0};
		const char *dest[] = {"255.255.255.255", GROUP};
		struct timeval tv = {0, 200000};
		time_t end = time(NULL) + 3;

		addr.sin_port = htons(PORT);
		for (int i = 0; i < 2; i++) {
			addr.sin_addr.s_addr = inet_addr(dest[i]);
			sendto(fd, probe, sizeof(probe), 0, (struct sockaddr *)&addr, sizeof(addr));
		}
		setsockopt(fd, SOL_SOCKET, SO_RCVTIMEO, &tv, sizeof(tv));
		printf("{\"devices\":[");
		while (time(NULL) < end && count < 64) {
			struct sockaddr_in from;
			socklen_t fl = sizeof(from);
			ssize_t n = recvfrom(fd, in, sizeof(in), 0, (struct sockaddr *)&from, &fl);
			if (n > 4 && in[0] == 1)
				print_device(in, n, &from, &count);
		}
		printf("]}\n");
		return 0;
	}

	addr.sin_port = htons(PORT);
	addr.sin_addr.s_addr = htonl(INADDR_ANY);
	if (bind(fd, (struct sockaddr *)&addr, sizeof(addr)) < 0) {
		perror("bind");
		return 1;
	}
	struct ip_mreqn mreq = { .imr_multiaddr.s_addr = inet_addr(GROUP),
				 .imr_ifindex = if_nametoindex(ifname) };
	setsockopt(fd, IPPROTO_IP, IP_ADD_MEMBERSHIP, &mreq, sizeof(mreq));

	for (;;) {
		struct sockaddr_in from;
		socklen_t fl = sizeof(from);
		ssize_t n = recvfrom(fd, in, sizeof(in), 0, (struct sockaddr *)&from, &fl);

		/* reply only to a bare v1 probe, never to another device's reply */
		if (n != 4 || in[0] != 1 || in[1] != 0 || in[2] || in[3])
			continue;
		size_t len = build_reply(fd, out, sizeof(out));
		sendto(fd, out, len, 0, (struct sockaddr *)&from, fl);
	}
}
