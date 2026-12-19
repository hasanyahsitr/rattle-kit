FROM ubuntu:24.04
LABEL org.opencontainers.image.source="https://github.com/hasanyahsitr/rattle-kit" \
      org.opencontainers.image.licenses="Apache-2.0"
RUN groupadd -g 10001 rattle && useradd --no-create-home -u 10001 -g 10001 -s /usr/sbin/nologin rattle
COPY --chmod=755 build/rattle build/antt /usr/local/bin/
COPY --chmod=755 docker/kit-run.sh /usr/local/bin/kit-run
COPY build/runtime/ /opt/rattle/
COPY build/notices/ /usr/share/doc/rattle/
ENV HOME=/tmp ANTT_CACHE_DIR=/tmp/antt-cache
WORKDIR /tmp
USER 10001:10001
CMD ["rattle","--help"]
