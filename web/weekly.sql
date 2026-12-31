-- In Cloudflare Data Studio, open the play Worker's Club object named club-v1.
-- Return the last seven complete UTC days. Skip the current partial day.
SELECT date('now','-7 days') AS first_day,
       date('now','-1 day') AS last_day,
       coalesce(sum(completed),0) AS games_completed,
       sum(started) AS starts,
       sum(rematches) AS rematches,
       sum(white_wins) AS white_wins,
       sum(black_wins) AS black_wins,
       sum(draws) AS draws,
       round(sum(duration_ms)/60000.0/nullif(sum(completed),0),1) AS mean_minutes,
       sum(created) AS invitations,
       sum(joined) AS joined,
       round(sum(join_ms)/1000.0/nullif(sum(joined),0),1) AS mean_join_seconds,
       sum(expired) AS unclaimed,
       sum(cancelled) AS cancelled,
       sum(aborted) AS aborted,
       sum(disconnected) AS disconnects,
       sum(resumed) AS resumes,
       sum("left") AS explicit_leaves
FROM cines_daily
WHERE day >= date('now','-7 days') AND day < date('now');
