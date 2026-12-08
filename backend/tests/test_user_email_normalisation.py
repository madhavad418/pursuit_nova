"""An address with invisible whitespace must never lock its owner out.

Reported twice in a row as "the credentials are correct but it is not logging in". Accounts here are
created by hand in Admin -> Users, addresses get pasted, and a pasted address often carries a leading
or trailing space. The create path stored that address verbatim while the login lookup was an exact
match, so the row was unreachable forever -- and because the Users list renders the space invisibly,
every screen agreed the account was fine and the failure read as a wrong password.

Both ends are normalised now: every write goes through norm_email, and the lookup trims the stored
column too, so a row already saved the old way resolves without anyone having to find and re-save it.
"""
import pytest
from sqlalchemy import select, update

from app.db import users
from app.main import LOGIN_ATTEMPTS, execute, row

SUPER, PWD = 'superadmin@jsan.local', 'PursuitNovaDemo@2026'
NEW_PWD = 'TempPassword@2026'


def _as(client, login, email, password=PWD):
    client.cookies.clear()
    return login(client, email=email, password=password)['user']


def _make(client, csrf_headers, email, name='Whitespace Probe'):
    r = client.post('/api/users', headers=csrf_headers(client), json={'data': {
        'name': name, 'email': email, 'password': NEW_PWD, 'role': 'BD Executive'}})
    assert r.status_code == 200, r.text
    return r.json()


def _stored_email(user_id):
    return row(select(users.c.email).where(users.c.id == user_id))['email']


# ------------------------------------------------------------------ the write is normalised

def test_a_pasted_address_is_stored_trimmed_and_folded(client, login, csrf_headers):
    _as(client, login, SUPER)
    made = _make(client, csrf_headers, '  Spaced.User@JsanConsulting.com  ')
    assert _stored_email(made['id']) == 'spaced.user@jsanconsulting.com', 'no space survives the write'


def test_the_owner_of_a_pasted_address_can_sign_in(client, login, csrf_headers):
    """The whole point. Creating the account the way an admin really does must leave a usable login."""
    _as(client, login, SUPER)
    _make(client, csrf_headers, ' padded.owner@jsanconsulting.com ', name='Padded Owner')
    client.cookies.clear()
    r = client.post('/api/auth/login', json={'email': 'padded.owner@jsanconsulting.com', 'password': NEW_PWD})
    assert r.status_code == 200, r.text


def test_an_edited_address_is_normalised_the_same_way(client, login, csrf_headers):
    _as(client, login, SUPER)
    made = _make(client, csrf_headers, 'editable.probe@jsanconsulting.com', name='Editable Probe')
    r = client.put(f"/api/users/{made['id']}", headers=csrf_headers(client),
                   json={'data': {'email': '  Edited.Probe@JsanConsulting.com  '}})
    assert r.status_code == 200, r.text
    assert _stored_email(made['id']) == 'edited.probe@jsanconsulting.com'


# ------------------------------------------------------------------ the login side is normalised

def test_an_address_typed_with_a_stray_space_still_signs_in(client, login):
    """The same paste happens in the login box, where it failed just as silently."""
    client.cookies.clear()
    r = client.post('/api/auth/login', json={'email': f'  {SUPER}  ', 'password': PWD})
    assert r.status_code == 200, r.text


def test_an_account_already_saved_with_whitespace_is_reachable(client, login, csrf_headers):
    """The repair half: rows the old create path already wrote must resolve without a hand edit,
    which is what makes this a fix for the live database and not only for the next account."""
    _as(client, login, SUPER)
    made = _make(client, csrf_headers, 'legacy.padded@jsanconsulting.com', name='Legacy Padded')
    # Exactly what the old code stored, written straight past the normalised endpoint.
    execute(update(users).where(users.c.id == made['id']).values(email=' legacy.padded@jsanconsulting.com '))
    assert _stored_email(made['id']).startswith(' '), 'the row really is the broken shape'

    client.cookies.clear()
    r = client.post('/api/auth/login', json={'email': 'legacy.padded@jsanconsulting.com', 'password': NEW_PWD})
    assert r.status_code == 200, r.text


# ------------------------------------------------------------------------- nothing is loosened

def test_a_wrong_password_is_still_refused_however_the_address_is_spaced(client):
    client.cookies.clear()
    r = client.post('/api/auth/login', json={'email': f'  {SUPER}  ', 'password': 'not-the-password'})
    assert r.status_code == 401


def test_an_unknown_address_is_still_refused(client):
    client.cookies.clear()
    assert client.post('/api/auth/login',
                       json={'email': '  nobody@jsanconsulting.com  ', 'password': PWD}).status_code == 401


def test_a_deactivated_account_is_still_refused(client, login, csrf_headers):
    _as(client, login, SUPER)
    made = _make(client, csrf_headers, 'deactivated.probe@jsanconsulting.com', name='Deactivated Probe')
    assert client.put(f"/api/users/{made['id']}", headers=csrf_headers(client),
                      json={'data': {'active': False}}).status_code == 200
    client.cookies.clear()
    r = client.post('/api/auth/login', json={'email': 'deactivated.probe@jsanconsulting.com', 'password': NEW_PWD})
    assert r.status_code == 401, 'trimming must not resurrect a disabled login'


def test_the_attempt_throttle_counts_spacing_variants_as_one_address(client):
    """Load-bearing, not cosmetic. Now that the lookup trims, a throttle keyed on the raw string
    would hand an attacker a fresh bucket of attempts per padding variant of the same address."""
    client.cookies.clear()
    target = 'throttle.probe@jsanconsulting.com'
    try:
        for i in range(8):
            padded = ' ' * (i + 1) + target  # a different raw string every single time
            assert client.post('/api/auth/login', json={'email': padded, 'password': 'wrong'}).status_code == 401
        r = client.post('/api/auth/login', json={'email': target, 'password': 'wrong'})
        assert r.status_code == 429, 'the attempts accumulated against one address'
    finally:
        LOGIN_ATTEMPTS.clear()
