package com.cloudai.service;

import com.cloudai.common.BizException;
import com.cloudai.common.Json;
import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.node.ObjectNode;
import lombok.RequiredArgsConstructor;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.scheduling.annotation.Scheduled;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;
import java.time.*;
import java.util.*;

/** Task authority stays in Meridian; native external case/attempt/judge are reused. */
@Service
@RequiredArgsConstructor
public class PlatformEvaluationService {
    private final JdbcTemplate db;
    private final ExternalEvaluationService external;
    private final ModelService models;
    @Value("${cloudai.ontodataworks.space:}") private String space;
    private static String id(){return UUID.randomUUID().toString().replace("-","");}
    private static String attempt(){return id()+id();}
    private static JsonNode parse(String v){try{return Json.M.readTree(v);}catch(Exception e){throw new IllegalStateException("Stored JSON invalid",e);}}
    private static JsonNode obj(JsonNode v){return v==null?Json.obj():v;}
    private static String required(JsonNode b,String f,int max){String v=b.path(f).asText("").trim();if(v.isEmpty()||v.length()>max)throw new BizException(422,"无效字段："+f);return v;}
    private List<JsonNode> rows(String sql,Object...args){return db.query(sql,(r,n)->parse(r.getString(1)),args);}
    private JsonNode task(String scope,String key){var r=rows("SELECT body FROM od_eval_task WHERE scope=? AND id=?",scope,key);if(r.isEmpty())throw new BizException(404,"任务不存在");return r.get(0);}
    private JsonNode run(String scope,String key){var r=rows("SELECT body FROM od_eval_run WHERE scope=? AND id=?",scope,key);if(r.isEmpty())throw new BizException(404,"批次不存在");return r.get(0);}
    private List<JsonNode> sources(String scope){return rows("SELECT body FROM od_eval_source WHERE scope=?",scope);}
    private void saveTask(String scope,JsonNode t){db.update("UPDATE od_eval_task SET body=?,enabled=?,archived=? WHERE scope=? AND id=?",t.toString(),t.path("enabled").asBoolean(),t.path("archived").asBoolean(),scope,t.path("id").asText());}
    private void saveRun(String scope,JsonNode r){db.update("UPDATE od_eval_run SET body=?,status=? WHERE scope=? AND id=?",r.toString(),r.path("status").asText(),scope,r.path("id").asText());}
    private void fresh(String scope){Long age=db.queryForObject("SELECT TIMESTAMPDIFF(SECOND,MAX(synced_at),CURRENT_TIMESTAMP) FROM od_eval_sync WHERE scope=?",Long.class,scope);if(age==null||age>90)throw new BizException(409,"会话授权清单已过期，请刷新来源后重试");}
    private boolean matches(JsonNode s,JsonNode f){
        String text=(s.path("title").asText()+s.path("source_id").asText()+s.path("question").asText()).toLowerCase();
        if(!text.contains(f.path("keyword").asText("").toLowerCase()))return false;
        for(String key:List.of("statuses","source_ids","interaction_modes")){
            JsonNode a=f.path(key);String field=key.equals("statuses")?"state":key.equals("source_ids")?"source_id":"interaction_mode";
            if(a.isArray()&&!a.isEmpty()){boolean ok=false;for(JsonNode v:a)if(v.asText().equals(s.path(field).asText()))ok=true;if(!ok)return false;}
        }
        Instant at=Instant.parse(s.path("updated_at").asText());
        if(f.path("time_mode").asText().equals("recent")&&at.isBefore(Instant.now().minusSeconds(f.path("recent_hours").asLong(24)*3600)))return false;
        if(f.path("time_mode").asText().equals("range")){
            if(!f.path("from").asText("").isBlank()&&at.isBefore(Instant.parse(f.path("from").asText())))return false;
            if(!f.path("to").asText("").isBlank()&&at.isAfter(Instant.parse(f.path("to").asText())))return false;
        }
        return true;
    }
    private List<JsonNode> candidates(String scope,JsonNode t){return sources(scope).stream().filter(s->matches(s,t.path("filters"))).toList();}
    private String next(JsonNode t){
        ZoneId zone=ZoneId.of(t.path("timezone").asText("Asia/Shanghai"));
        ZonedDateTime n=ScheduleService.parse(t.path("cron").asText()).next(ZonedDateTime.now(zone));
        return n==null?"":n.toInstant().toString();
    }
    private ObjectNode config(JsonNode b){
        ObjectNode t=((ObjectNode)b).deepCopy();
        t.put("name",required(b,"name",160));
        String model=required(b,"judge_model",256);models.resolve(space,model);
        if(!List.of("LOG_REVIEW","REPLAY").contains(b.path("mode").asText()))throw new BizException(422,"请选择评测方式");
        String trigger=b.path("trigger").asText("manual");if(!List.of("manual","schedule","realtime").contains(trigger))throw new BizException(422,"触发方式无效");
        int pass=b.path("pass_score").asInt(60);if(pass<0||pass>100)throw new BizException(422,"及格线须在0至100之间");
        ZoneId.of(b.path("timezone").asText("Asia/Shanghai"));
        if(b.path("criteria").asText().length()>4000)throw new BizException(422,"评分标准过长");
        t.put("trigger",trigger).put("pass_score",pass).put("skip_evaluated",b.path("skip_evaluated").asBoolean(true));
        t.put("enabled",b.path("enabled").asBoolean(false));t.set("filters",obj(b.get("filters")));
        if(trigger.equals("schedule"))t.put("next_fire_at",next(t));
        else t.putNull("next_fire_at");
        return t;
    }
    private JsonNode sync(String scope,JsonNode b){
        if(!b.path("sources").isArray()||b.path("sources").size()>500)throw new BizException(422,"来源清单超过500条");
        db.update("DELETE FROM od_eval_source WHERE scope=?",scope);
        for(JsonNode s:b.path("sources")){
            required(s,"source_id",80);required(s,"version",64);required(s,"case_id",64);
            if(s.path("judge_input").asText().length()>60000)throw new BizException(422,"证据过长");
            db.update("INSERT INTO od_eval_source(scope,source_id,body) VALUES(?,?,?)",scope,s.path("source_id").asText(),s.toString());
        }
        db.update("INSERT INTO od_eval_sync(scope) VALUES(?) ON DUPLICATE KEY UPDATE synced_at=CURRENT_TIMESTAMP",scope);
        return Json.obj().put("count",b.path("sources").size());
    }
    private JsonNode start(String scope,ObjectNode t,String trigger,String command){
        fresh(scope);
        String tid=t.path("id").asText();
        db.queryForList("SELECT id FROM od_eval_task WHERE scope=? AND id=? FOR UPDATE",scope,tid);
        t=(ObjectNode)task(scope,tid);
        if(t.path("archived").asBoolean()||(!trigger.equals("manual")&&!t.path("enabled").asBoolean()))throw new BizException(409,"任务已暂停或归档");
        var existing=rows("SELECT body FROM od_eval_run WHERE scope=? AND task_id=? AND command_key=?",scope,tid,command);
        if(!existing.isEmpty())return summary(scope,existing.get(0));
        Integer active=db.queryForObject("SELECT COUNT(*) FROM od_eval_run WHERE scope=? AND task_id=? AND status='running'",Integer.class,scope,tid);
        if(active!=null&&active>0)throw new BizException(409,"任务已有运行中批次");
        List<JsonNode> selected=new ArrayList<>();
        for(JsonNode s:candidates(scope,t)){
            if(trigger.equals("realtime")&&Instant.parse(s.path("updated_at").asText()).isBefore(Instant.parse(t.path("enabled_since").asText())))continue;
            if(t.path("skip_evaluated").asBoolean()||trigger.equals("realtime")){
                Integer n=db.queryForObject("SELECT COUNT(*) FROM od_eval_item WHERE scope=? AND task_id=? AND source_id=? AND source_version=? AND task_revision=? AND (?=1 OR status NOT IN ('failed','cancelled'))",Integer.class,scope,tid,s.path("source_id").asText(),s.path("version").asText(),t.path("revision").asInt(),trigger.equals("realtime")?1:0);
                if(n!=null&&n>0)continue;
            }
            selected.add(s);if(selected.size()>=t.path("max_cases").asInt(100))break;
        }
        if(selected.isEmpty())return Json.obj().put("status","skipped").put("total",0);
        String rid=id();ObjectNode r=Json.obj().put("id",rid).put("task_id",tid).put("status","running").put("trigger",trigger).put("started_at",Instant.now().toString()).put("total",selected.size());r.set("task_snapshot",t.deepCopy());
        db.update("INSERT INTO od_eval_run(id,scope,task_id,command_key,status,body) VALUES(?,?,?,?,'running',?)",rid,scope,tid,command,r.toString());
        for(JsonNode s:selected){
            ObjectNode item=Json.obj().put("id",id()).put("run_id",rid).put("task_id",tid).put("source_id",s.path("source_id").asText()).put("source_version",s.path("version").asText()).put("task_revision",t.path("revision").asInt());
            item.set("source",s.deepCopy());item.set("task_snapshot",t.deepCopy());item.put("status",t.path("mode").asText().equals("REPLAY")?"waiting_replay":"pending");
            db.update("INSERT INTO od_eval_item(id,scope,run_id,task_id,source_id,source_version,task_revision,status,body) VALUES(?,?,?,?,?,?,?,?,?)",item.path("id").asText(),scope,rid,tid,s.path("source_id").asText(),s.path("version").asText(),t.path("revision").asInt(),item.path("status").asText(),item.toString());
        }
        t.put("last_run_at",Instant.now().toString());saveTask(scope,t);return summary(scope,r);
    }
    private ObjectNode itemView(String scope,JsonNode raw){
        ObjectNode i=((ObjectNode)raw).deepCopy();String aid=i.path("attempt_id").asText();
        if(!aid.isBlank()){
            JsonNode c=external.load(space,i.path("source").path("case_id").asText());
            for(JsonNode a:c.path("attempts"))if(aid.equals(a.path("id").asText())){
                i.set("attempt",a);String state=a.path("state").asText();
                i.put("status",switch(state){case "SUCCEEDED"->"success";case "FAILED","INTERRUPTED"->"failed";case "CANCELLED"->"cancelled";default->"running";});
            }
            i.set("annotations",c.path("annotations"));
        }
        i.remove("task_snapshot");ObjectNode source=(ObjectNode)i.path("source");source.remove("judge_input");
        i.remove("score_evidence");
        if(!i.path("status").asText().equals(raw.path("status").asText()))
            db.update("UPDATE od_eval_item SET status=? WHERE scope=? AND id=?",i.path("status").asText(),scope,i.path("id").asText());
        i.put("pass_score",raw.path("task_snapshot").path("pass_score").asInt(60));
        return i;
    }
    private JsonNode summary(String scope,JsonNode original){
        ObjectNode r=((ObjectNode)original).deepCopy();List<JsonNode> items=rows("SELECT body FROM od_eval_item WHERE scope=? AND run_id=? ORDER BY created_at,id",scope,r.path("id").asText());
        int done=0,failed=0,cancelled=0,passed=0,interaction=0;double sum=0;
        for(JsonNode raw:items){JsonNode i=itemView(scope,raw);String status=i.path("status").asText();
            if(status.equals("success")){done++;double score=i.path("attempt").path("result").path("score").asDouble();sum+=score;if(score>=original.path("task_snapshot").path("pass_score").asInt(60))passed++;}
            if(status.equals("failed"))failed++;
            if(status.equals("needs_interaction"))interaction++;
            if(status.equals("cancelled"))cancelled++;
        }
        r.put("done",done).put("failed",failed).put("cancelled",cancelled).put("pass_count",passed).put("needs_interaction",interaction);
        if(done>0)r.put("avg_score",Math.round(sum/done*10)/10.0);else r.putNull("avg_score");
        if(done+failed+cancelled==items.size()&&r.path("status").asText().equals("running")){
            r.put("status",failed>0?(done>0?"partial":"failed"):cancelled>0?"stopped":"success");r.put("finished_at",Instant.now().toString());saveRun(scope,r);
        }
        r.remove("task_snapshot");return r;
    }
    private JsonNode detail(String scope,String tid){
        ObjectNode t=((ObjectNode)task(scope,tid)).deepCopy();var rs=rows("SELECT body FROM od_eval_run WHERE scope=? AND task_id=? ORDER BY created_at DESC LIMIT 100",scope,tid);
        var runs=t.putArray("runs");for(JsonNode r:rs)runs.add(summary(scope,r));
        var items=rows("SELECT body FROM od_eval_item WHERE scope=? AND task_id=? ORDER BY created_at DESC,id LIMIT 1000",scope,tid);
        var results=t.putArray("results");for(JsonNode r:items)results.add(itemView(scope,r));
        Map<String,JsonNode> latest=new LinkedHashMap<>();
        for(JsonNode i:results)if(i.path("status").asText().equals("success"))latest.putIfAbsent(i.path("source_id").asText(),i);
        double sum=0;int pass=0,annotated=0;for(JsonNode i:latest.values()){
            double s=i.path("attempt").path("result").path("score").asDouble();sum+=s;if(s>=t.path("pass_score").asInt())pass++;
            for(JsonNode a:i.path("annotations"))if(a.path("annotation").path("attempt_id").asText().equals(i.path("attempt_id").asText())){annotated++;break;}
        }
        t.put("session_count",latest.size()).put("annotated_count",annotated).put("run_count",rs.size());
        t.put("running",false);for(JsonNode r:runs)if(r.path("status").asText().equals("running"))t.put("running",true);
        if(latest.isEmpty()){t.putNull("avg_score");t.putNull("pass_rate");}else{t.put("avg_score",Math.round(sum/latest.size()*10)/10.0);t.put("pass_rate",Math.round(pass*1000.0/latest.size())/10.0);}
        return t;
    }
    private void storeItem(String scope,JsonNode i){db.update("UPDATE od_eval_item SET status=?,body=? WHERE scope=? AND id=?",i.path("status").asText(),i.toString(),scope,i.path("id").asText());}
    private JsonNode enqueue(String scope,ObjectNode i,JsonNode evidence){
        JsonNode t=i.path("task_snapshot"),s=i.path("source");String aid=attempt();
        fresh(scope);
        Integer accessible=db.queryForObject("SELECT COUNT(*) FROM od_eval_source WHERE scope=? AND source_id=?",Integer.class,scope,s.path("source_id").asText());
        if(accessible==null||accessible==0)throw new BizException(403,"当前会话来源已不可访问");
        external.register(space,s.path("case_id").asText(),s.path("context"));
        ObjectNode b=Json.obj().put("replay_run_id",evidence.path("replay_run_id").asText(s.path("source_id").asText())).put("judge_input",evidence.path("judge_input").asText());
        b.put("judge_model",t.path("judge_model").asText()).put("criteria",t.path("criteria").asText());b.set("checks",obj(evidence.get("checks")));
        external.enqueue(space,s.path("case_id").asText(),aid,b);
        i.set("score_evidence",evidence.deepCopy());
        i.put("attempt_id",aid).put("status","running");i.remove("error");storeItem(scope,i);
        ObjectNode batch=(ObjectNode)run(scope,i.path("run_id").asText());batch.put("status","running");batch.remove("finished_at");saveRun(scope,batch);
        return itemView(scope,i);
    }
    @Transactional
    public JsonNode dispatch(String scope,String method,String path,JsonNode input){
        JsonNode b=obj(input);String[] p=path.replaceFirst("^/","").split("/");
        if(path.equals("/sources")&&method.equals("PUT"))return sync(scope,b);
        if(path.equals("/options")){
            ObjectNode o=Json.obj().put("task_api",true).put("default_judge",Objects.toString(models.defaultRef(space),""));
            var all=o.putArray("models");
            for(var row:db.queryForList("SELECT p.provider_key,p.name,d.model_id,d.display_name FROM model_provider p JOIN model_def d ON d.provider_id=p.id WHERE p.space_id=?",space))all.addObject().put("ref",row.get("provider_key")+"/"+row.get("model_id")).put("name",Objects.toString(row.get("display_name"),row.get("model_id").toString()));
            return o;
        }
        if(path.equals("/cron-preview")){ObjectNode o=Json.obj();o.put("next_fire_at",next(b));return o;}
        if(path.equals("/candidates")){fresh(scope);ObjectNode o=Json.obj();var a=o.putArray("records");for(JsonNode s:candidates(scope,b)){ObjectNode c=((ObjectNode)s).deepCopy();c.remove("judge_input");a.add(c);}o.put("total",a.size());return o;}
        if(path.equals("/tasks")&&method.equals("GET")){
            ObjectNode out=Json.obj();var a=out.putArray("records");for(JsonNode t:rows("SELECT body FROM od_eval_task WHERE scope=? AND archived=0 ORDER BY created_at DESC",scope)){
                ObjectNode d=(ObjectNode)detail(scope,t.path("id").asText());d.remove(List.of("runs","results"));a.add(d);
            }return out;
        }
        if(path.equals("/tasks")&&method.equals("POST")){
            String command=required(b,"command_key",180);var old=rows("SELECT body FROM od_eval_task WHERE scope=? AND command_key=?",scope,command);if(!old.isEmpty())return old.get(0);
            ObjectNode t=config(b);t.remove("command_key");t.put("id",id()).put("revision",1).put("archived",false).put("created_at",Instant.now().toString()).put("enabled_since",Instant.now().toString());
            db.update("INSERT INTO od_eval_task(id,scope,command_key,body,enabled,archived) VALUES(?,?,?,?,?,0)",t.path("id").asText(),scope,command,t.toString(),t.path("enabled").asBoolean());return t;
        }
        if(p[0].equals("tasks")&&p.length>=2){String tid=p[1];ObjectNode t=(ObjectNode)task(scope,tid);
            if(p.length==2&&method.equals("GET"))return detail(scope,tid);
            db.queryForList("SELECT id FROM od_eval_task WHERE scope=? AND id=? FOR UPDATE",scope,tid);
            t=(ObjectNode)task(scope,tid);
            if(p.length==2&&method.equals("PUT")){
                if(b.path("revision").asInt()!=t.path("revision").asInt())throw new BizException(409,"任务已更新，请刷新");
                ObjectNode n=config(b);n.put("id",tid).put("revision",t.path("revision").asInt()+1).put("archived",false).put("created_at",t.path("created_at").asText()).put("enabled_since",Instant.now().toString());saveTask(scope,n);return n;
            }
            if(p.length==3&&p[2].equals("enabled")){t.put("enabled",b.path("enabled").asBoolean()).put("enabled_since",Instant.now().toString());if(t.path("trigger").asText().equals("schedule"))t.put("next_fire_at",next(t));saveTask(scope,t);return t;}
            if(p.length==3&&p[2].equals("archive")){t.put("archived",true).put("enabled",false);saveTask(scope,t);return t;}
            if(p.length==3&&p[2].equals("run")){if(t.path("archived").asBoolean())throw new BizException(409,"任务已归档");return start(scope,t,"manual",required(b,"command_key",180));}
        }
        if(p[0].equals("runs")&&p.length==3&&p[2].equals("stop")){
            ObjectNode r=(ObjectNode)run(scope,p[1]);r.put("status","stopped").put("finished_at",Instant.now().toString());saveRun(scope,r);
            for(JsonNode raw:rows("SELECT body FROM od_eval_item WHERE scope=? AND run_id=?",scope,p[1])){
                ObjectNode i=(ObjectNode)raw;String aid=i.path("attempt_id").asText();
                if(!aid.isBlank())db.update("UPDATE external_eval_attempt SET status='CANCELLED' WHERE space_id=? AND case_id=? AND attempt_id=? AND status IN ('QUEUED','RUNNING')",space,i.path("source").path("case_id").asText(),aid);
                if(!itemView(scope,i).path("status").asText().equals("success")){i.put("status","cancelled");storeItem(scope,i);}
            }return summary(scope,r);
        }
        if(p[0].equals("items")&&p.length==3){var list=rows("SELECT body FROM od_eval_item WHERE scope=? AND id=? FOR UPDATE",scope,p[1]);if(list.isEmpty())throw new BizException(404,"评测项不存在");ObjectNode i=(ObjectNode)list.get(0);
            if(p[2].equals("rerun")){String st=itemView(scope,i).path("status").asText();if(List.of("pending","running","waiting_replay","needs_interaction").contains(st))throw new BizException(409,"请先完成重放会话；系统将自动接续评分");return enqueue(scope,i,i.has("score_evidence")?i.path("score_evidence"):i.path("source"));}
            if(p[2].equals("replay")){
                if(!List.of("waiting_replay","needs_interaction").contains(i.path("status").asText()))throw new BizException(409,"重放项已变化");
                if(b.has("error")){i.put("status","needs_interaction").put("error",b.path("error").asText());if(b.has("replay_run_id"))i.put("replay_run_id",b.path("replay_run_id").asText());storeItem(scope,i);return i;}
                return enqueue(scope,i,b);
            }
        }
        if(path.equals("/replay-work")){ObjectNode o=Json.obj();var a=o.putArray("records");for(JsonNode i:rows("SELECT body FROM od_eval_item WHERE scope=? AND status IN ('waiting_replay','needs_interaction') LIMIT 20",scope))a.add(i);return o;}
        throw new BizException(404,"评测接口不存在");
    }
    @Scheduled(fixedDelay=5000)
    @Transactional
    public void tick(){
        if(space.isBlank())return;
        for(var row:db.queryForList("SELECT scope,body FROM od_eval_task WHERE archived=0 AND enabled=1")){
            try{String scope=(String)row.get("scope");ObjectNode t=(ObjectNode)parse(row.get("body").toString());fresh(scope);
                db.queryForList("SELECT id FROM od_eval_task WHERE scope=? AND id=? FOR UPDATE",scope,t.path("id").asText());
                t=(ObjectNode)task(scope,t.path("id").asText());if(!t.path("enabled").asBoolean()||t.path("archived").asBoolean())continue;
                String trigger=t.path("trigger").asText();
                if(trigger.equals("manual"))continue;
                if(trigger.equals("schedule")&&Instant.parse(t.path("next_fire_at").asText()).isAfter(Instant.now()))continue;
                start(scope,t,trigger,trigger+":"+id());
                if(trigger.equals("schedule")){t=(ObjectNode)task(scope,t.path("id").asText());t.put("next_fire_at",next(t));saveTask(scope,t);}
            }catch(RuntimeException ignored){/* unavailable source snapshot: fail closed until the platform resynchronizes */}
        }
        for(var row:db.queryForList("SELECT scope,body FROM od_eval_item WHERE status='pending' ORDER BY created_at LIMIT 50")){
            String scope=(String)row.get("scope");ObjectNode i=(ObjectNode)parse(row.get("body").toString());
            try{
                fresh(scope);
                if(db.update("UPDATE od_eval_item SET status='dispatching' WHERE scope=? AND id=? AND status='pending'",scope,i.path("id").asText())!=1)continue;
                enqueue(scope,i,i.path("source"));
            }catch(RuntimeException e){i.put("status","failed").put("error","来源已失效或评分提交失败，请刷新后重评");storeItem(scope,i);}
        }
        for(var row:db.queryForList("SELECT scope,body FROM od_eval_run WHERE status='running'"))try{summary((String)row.get("scope"),parse(row.get("body").toString()));}catch(RuntimeException ignored){}
    }
}
