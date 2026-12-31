# pg_dump of the same major version as the server, plus encryption and an S3 client.
FROM postgres:16-alpine
RUN apk add --no-cache aws-cli gnupg tzdata
COPY backup.sh restore.sh run.sh /usr/local/bin/
RUN chmod +x /usr/local/bin/backup.sh /usr/local/bin/restore.sh /usr/local/bin/run.sh
USER postgres
ENTRYPOINT ["run.sh"]
