-- Stops the trial from cron-trial.sql. The extensions and the Vault secrets stay, because the real
-- dispatcher uses them later.
select cron.unschedule(jobid) from cron.job where jobname = 'dispatch-trial';

-- Must return no rows.
select jobid, jobname, schedule from cron.job where jobname = 'dispatch-trial';
