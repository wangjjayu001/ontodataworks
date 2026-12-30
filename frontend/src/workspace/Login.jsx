import React, {useState} from 'react';
import {Alert, Button, Divider, Form, Input, Tag} from 'antd';
import {ArrowRight, Globe, Layers3, MessagesSquare, ShieldCheck, Sparkles} from 'lucide-react';
import {api, setCsrf} from './api.js';

export function Login({onLogin}) {
  const [pending, setPending] = useState('');
  const [error, setError] = useState('');

  async function onFinish(values) {
    setPending('login');
    setError('');
    try {
      const data = await api('/auth/login', 'POST', values);
      setCsrf(data.csrf);
      await onLogin();
    } catch (e) {
      setError(e.message || '登录失败，请检查账号密码');
    } finally {
      setPending('');
    }
  }

  async function enterGuest() {
    setPending('guest');
    setError('');
    try {
      const data = await api('/auth/guest', 'POST', {});
      setCsrf(data.csrf);
      await onLogin();
    } catch (e) {
      setError(e.message || '无法进入访客空间，请稍后重试');
    } finally {
      setPending('');
    }
  }

  return (
    <div className="login-page">
      <section className="login-hero">
        <div className="login-brand">
          <img src="/mark.svg" alt=""/>
          <span>OntoDataWorks</span>
          <Tag color="blue" bordered={false} style={{marginInlineStart: 4}}>工作台</Tag>
        </div>

        <div className="login-story">
          <Tag color="geekblue" bordered={false} icon={<Sparkles size={12} style={{verticalAlign: '-2px', marginRight: 4}}/>}>
            DataWorks 能力体系 × 本体语义取数
          </Tag>
          <h1>从统一语义，<br/>到可信数据服务。</h1>
          <p>
            查询业务指标，查看计算口径与数据来源，
            在同一工作空间管理数据资产、开发任务与访问权限。
          </p>

          <div className="login-flow-card">
            <div style={{display: 'flex', alignItems: 'center', justifyContent: 'space-between', fontSize: 13}}>
              <span style={{display: 'inline-flex', alignItems: 'center', gap: 6, fontWeight: 600}}>
                <MessagesSquare size={15}/> 示例链路：上月各渠道实付金额
              </span>
              <span style={{color: '#93c5fd', fontSize: 12}}>受控可追溯</span>
            </div>
            <div className="login-flow-steps">
              <div className="login-flow-step"><strong>1. 拆解业务意图</strong><span>识别指标、维度与时间窗口</span></div>
              <div className="login-flow-step"><strong>2. 关联语义资产</strong><span>绑定权威修订与物理表映射</span></div>
              <div className="login-flow-step"><strong>3. 核验访问边界</strong><span>只读事务、行列策略与限流</span></div>
              <div className="login-flow-step"><strong>4. 输出可信证据</strong><span>SQL、批次与血缘全程可回溯</span></div>
            </div>
          </div>
        </div>

        <div style={{display: 'flex', gap: 18, fontSize: 12.5, color: '#94a3b8', flexWrap: 'wrap'}}>
          <span style={{display: 'inline-flex', alignItems: 'center', gap: 6}}><Layers3 size={14}/> 统一数仓与语义建模</span>
          <span style={{display: 'inline-flex', alignItems: 'center', gap: 6}}><ShieldCheck size={14}/> 全链路血缘与治理</span>
        </div>
      </section>

      <section className="login-form-pane">
        <div className="login-box">
          <Tag color="blue" bordered={false}>工作空间</Tag>
          <h2>登录 OntoDataWorks</h2>
          <p className="sub">输入管理员或成员账号，或直接进入独立访客体验空间。</p>

          {error && <Alert type="error" showIcon message={error} style={{marginBottom: 16}}/>}

          <Form layout="vertical" onFinish={onFinish} requiredMark="optional">
            <Form.Item label="账号" name="username" rules={[{required: true, message: '请输入账号'}]}>
              <Input size="large" autoComplete="username" placeholder="例如 admin" autoFocus/>
            </Form.Item>
            <Form.Item label="密码" name="password" rules={[{required: true, message: '请输入密码'}]}>
              <Input.Password size="large" autoComplete="current-password" placeholder="请输入密码"/>
            </Form.Item>
            <Button type="primary" htmlType="submit" size="large" block loading={pending === 'login'} disabled={!!pending}>
              登录工作空间 <ArrowRight size={15} style={{verticalAlign: '-2px', marginLeft: 4}}/>
            </Button>
          </Form>

          <Divider plain style={{margin: '20px 0 14px', fontSize: 12, color: 'var(--text-muted)'}}>或快速体验</Divider>

          <div className="login-guest-box">
            <Button size="large" block icon={<Globe size={16}/>} loading={pending === 'guest'} disabled={!!pending} onClick={enterGuest}>
              免账号访客体验
            </Button>
            <p style={{margin: '8px 0 0', fontSize: 12, color: 'var(--text-muted)', textAlign: 'center'}}>
              进入隔离的电商数据验证空间，可直接预览资产、SQL 查询与数据服务。
            </p>
          </div>
        </div>
      </section>
    </div>
  );
}
